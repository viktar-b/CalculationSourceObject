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

const MONOSYMMETRIC_LTB_MODULES = [
  {
    source: 'shared/en1993/buckling/elastic_critical_moment.cso.py',
    needsProjectRoot: true,
  },
  {
    source: 'shared/en1993/buckling/moment_factors.cso.py',
    needsProjectRoot: false,
  },
  {
    source: 'steel/en1993/tee_split_from_i/effective_bending.cso.py',
    needsProjectRoot: true,
  },
  {
    source: 'steel/en1993/tee_split_from_i/bending_ltb.cso.py',
    needsProjectRoot: true,
  },
  {
    source: 'steel/en1993/ehs/bending.cso.py',
    needsProjectRoot: true,
  },
  {
    source: 'steel/en1993/ehs/bending_ltb.cso.py',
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
  tempDir = mkdtempSync(join(tmpdir(), 'cso-en1993-monosym-ltb-'));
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

describe('EN 1993-1-1 monosymmetric M_cr, C1/C2/C3/k_c helpers, and Tee/EHS bending & LTB', () => {
  test('bindings check and strict lint pass across all new and updated modules', () => {
    const bindingsCheck = runCso(['bindings', workCalcs, '--check']);
    expect(bindingsCheck.status, bindingsCheck.stderr).toBe(0);

    for (const mod of MONOSYMMETRIC_LTB_MODULES) {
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

  test('multi-branch cso verify passes across M_cr 3-factor, moment_factors, Tee, and EHS branches', () => {
    const validCases: {
      label: string;
      source: string;
      inputs?: Record<string, number>;
    }[] = [
      {
        label: 'M_cr doubly symmetric default',
        source: 'shared/en1993/buckling/elastic_critical_moment.cso.py',
      },
      {
        label: 'M_cr destabilizing load height z_g > 0',
        source: 'shared/en1993/buckling/elastic_critical_moment.cso.py',
        inputs: {
          moment_factor_c1: 1.127,
          moment_factor_c2: 0.454,
          load_height_zg: 225.0,
        },
      },
      {
        label: 'M_cr stabilizing load height z_g < 0 and monosymmetric z_j > 0',
        source: 'shared/en1993/buckling/elastic_critical_moment.cso.py',
        inputs: {
          moment_factor_c1: 1.127,
          moment_factor_c2: 0.454,
          load_height_zg: -225.0,
          moment_factor_c3: 0.525,
          monosymmetry_parameter_zj: 120.0,
        },
      },
      {
        label: 'M_cr stem-compressed monosymmetric z_j < 0',
        source: 'shared/en1993/buckling/elastic_critical_moment.cso.py',
        inputs: {
          moment_factor_c1: 1.0,
          moment_factor_c3: 1.0,
          monosymmetry_parameter_zj: -120.0,
        },
      },
      {
        label: 'moment_factors linear end moments psi = +1.0',
        source: 'shared/en1993/buckling/moment_factors.cso.py',
        inputs: { loading_case: 1, end_moment_ratio_psi: 1.0 },
      },
      {
        label: 'moment_factors linear end moments psi = 0.0',
        source: 'shared/en1993/buckling/moment_factors.cso.py',
        inputs: { loading_case: 1, end_moment_ratio_psi: 0.0 },
      },
      {
        label: 'moment_factors linear end moments psi = -1.0 (capped C_1)',
        source: 'shared/en1993/buckling/moment_factors.cso.py',
        inputs: { loading_case: 1, end_moment_ratio_psi: -1.0 },
      },
      {
        label: 'moment_factors simply supported UDL',
        source: 'shared/en1993/buckling/moment_factors.cso.py',
        inputs: { loading_case: 2 },
      },
      {
        label: 'moment_factors central point load',
        source: 'shared/en1993/buckling/moment_factors.cso.py',
        inputs: { loading_case: 3 },
      },
      {
        label: 'moment_factors equal third-point loads',
        source: 'shared/en1993/buckling/moment_factors.cso.py',
        inputs: { loading_case: 4 },
      },
      {
        label: 'moment_factors fixed-end UDL',
        source: 'shared/en1993/buckling/moment_factors.cso.py',
        inputs: { loading_case: 5 },
      },
      {
        label: 'tee flange in compression (Class 1 default)',
        source: 'steel/en1993/tee_split_from_i/bending_ltb.cso.py',
        inputs: { bending_direction: 1 },
      },
      {
        label: 'tee stem toe in compression (Class 4 stem, negative z_j)',
        source: 'steel/en1993/tee_split_from_i/bending_ltb.cso.py',
        inputs: { bending_direction: 2 },
      },
      {
        label: 'tee UDL with destabilizing load height and high shear',
        source: 'steel/en1993/tee_split_from_i/bending_ltb.cso.py',
        inputs: {
          bending_direction: 1,
          moment_factor_c1: 1.127,
          moment_factor_c2: 0.454,
          load_height_zg: 8.1,
          moment_factor_c3: 0.525,
          rho_v: 0.25,
        },
      },
      {
        label: 'tee Class 4 flange and minor axis',
        source: 'steel/en1993/tee_split_from_i/bending_ltb.cso.py',
        inputs: {
          section_breadth: 400.0,
          section_depth: 300.0,
          web_thickness: 12.0,
          flange_thickness: 10.0,
          root_radius: 12.0,
          bending_direction: 1,
        },
      },
      {
        label: 'ehs major-axis Class 1 active LTB',
        source: 'steel/en1993/ehs/bending_ltb.cso.py',
        inputs: { bending_axis: 1, buckling_length_lt: 12000.0 },
      },
      {
        label: 'ehs major-axis Class 4 cold-formed S460 with load height',
        source: 'steel/en1993/ehs/bending_ltb.cso.py',
        inputs: {
          major_outer_diameter: 500.0,
          minor_outer_diameter: 250.0,
          wall_thickness: 6.0,
          manufacturing_process: 2,
          steel_grade: 460,
          delivery_condition: 3,
          bending_axis: 1,
          buckling_length_lt: 18000.0,
          moment_factor_c1: 1.127,
          moment_factor_c2: 0.454,
          load_height_zg: 250.0,
          rho_v: 0.2,
        },
      },
      {
        label: 'ehs minor-axis bending (LTB inactive)',
        source: 'steel/en1993/ehs/bending_ltb.cso.py',
        inputs: { bending_axis: 2, buckling_length_lt: 20000.0 },
      },
      {
        label: 'ehs degenerate circular h = b (CHS limit)',
        source: 'steel/en1993/ehs/bending_ltb.cso.py',
        inputs: {
          major_outer_diameter: 219.1,
          minor_outer_diameter: 219.1,
          wall_thickness: 6.3,
          bending_axis: 1,
          buckling_length_lt: 20000.0,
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

  test('invalid inputs are rejected by bounds, Literal choices, and leading asserts', () => {
    const invalidCases: {
      label: string;
      source: string;
      inputs: Record<string, number>;
    }[] = [
      {
        label: 'moment_factors invalid loading case',
        source: 'shared/en1993/buckling/moment_factors.cso.py',
        inputs: { loading_case: 9 },
      },
      {
        label: 'moment_factors psi out of bounds (> 1)',
        source: 'shared/en1993/buckling/moment_factors.cso.py',
        inputs: { loading_case: 1, end_moment_ratio_psi: 1.5 },
      },
      {
        label: 'M_cr negative C_2 rejected',
        source: 'shared/en1993/buckling/elastic_critical_moment.cso.py',
        inputs: { moment_factor_c2: -0.5 },
      },
      {
        label: 'M_cr negative C_3 rejected',
        source: 'shared/en1993/buckling/elastic_critical_moment.cso.py',
        inputs: { moment_factor_c3: -0.1 },
      },
      {
        label: 'tee invalid bending direction rejected',
        source: 'steel/en1993/tee_split_from_i/bending_ltb.cso.py',
        inputs: { bending_direction: 3 },
      },
      {
        label: 'tee impossible geometry assert rejected',
        source: 'steel/en1993/tee_split_from_i/bending_ltb.cso.py',
        inputs: {
          section_depth: 25.0,
          flange_thickness: 16.0,
          root_radius: 15.0,
        },
      },
      {
        label: 'ehs major < minor diameter assert rejected',
        source: 'steel/en1993/ehs/bending_ltb.cso.py',
        inputs: {
          major_outer_diameter: 120.0,
          minor_outer_diameter: 150.0,
          wall_thickness: 8.0,
        },
      },
      {
        label: 'ehs invalid bending axis rejected',
        source: 'steel/en1993/ehs/bending_ltb.cso.py',
        inputs: { bending_axis: 4 },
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

  test('non-duplicative physics invariants and backward compatibility hold', () => {
    const script = `
import math
import sys

sys.path.insert(0, ${JSON.stringify(workCalcs)})

from _cso_bindings.shared.en1993.buckling.elastic_critical_moment import calculate as calc_mcr
from _cso_bindings.shared.en1993.buckling.moment_factors import calculate as calc_mf
from _cso_bindings.steel.en1993.tee_split_from_i.bending_ltb import calculate as tee_bltb
from _cso_bindings.steel.en1993.ehs.bending_ltb import calculate as ehs_bltb
from _cso_bindings.steel.en1993.chs.bending_ltb import calculate as chs_bltb
from _cso_bindings.steel.en1993.hot_rolled_i.bending_ltb import calculate as i_bltb

# 1. Doubly symmetric M_cr backward-compatibility and z_g / z_j sign conventions
mcr_base = calc_mcr()
mcr_zero_off = calc_mcr(moment_factor_c2=0.454, load_height_zg=0.0, moment_factor_c3=0.525, monosymmetry_parameter_zj=0.0)
assert math.isclose(mcr_base["elastic_critical_moment"], mcr_zero_off["elastic_critical_moment"], rel_tol=1e-12)

mcr_stab = calc_mcr(moment_factor_c1=1.127, moment_factor_c2=0.454, load_height_zg=-200.0)
mcr_mid = calc_mcr(moment_factor_c1=1.127, moment_factor_c2=0.454, load_height_zg=0.0)
mcr_destab = calc_mcr(moment_factor_c1=1.127, moment_factor_c2=0.454, load_height_zg=200.0)
assert mcr_stab["elastic_critical_moment"] > mcr_mid["elastic_critical_moment"] > mcr_destab["elastic_critical_moment"] > 0.0

mcr_fl = calc_mcr(moment_factor_c3=1.0, monosymmetry_parameter_zj=100.0)
mcr_st = calc_mcr(moment_factor_c3=1.0, monosymmetry_parameter_zj=-100.0)
assert mcr_fl["elastic_critical_moment"] > mcr_base["elastic_critical_moment"] > mcr_st["elastic_critical_moment"] > 0.0

# Existing doubly symmetric caller still evaluates cleanly
i_res = i_bltb()
assert 0.0 < i_res["buckling_moment_resistance"] <= i_res["bending_resistance"]

# 2. moment_factors monotonicity and bounds across cases
prev_c1 = 0.0
prev_kc = 2.0
for psi in (1.0, 0.5, 0.0, -0.5, -1.0):
    mf = calc_mf(loading_case=1, end_moment_ratio_psi=psi)
    assert mf["moment_factor_c1"] >= prev_c1
    assert mf["moment_modification_kc"] < prev_kc
    assert 0.0 < mf["moment_modification_kc"] <= 1.0
    assert mf["moment_factor_c2"] == 0.0
    prev_c1 = mf["moment_factor_c1"]
    prev_kc = mf["moment_modification_kc"]

for case in (2, 3, 4, 5):
    mf = calc_mf(loading_case=case)
    assert mf["moment_factor_c1"] > 1.0
    assert mf["moment_factor_c2"] > 0.0
    assert mf["moment_factor_c3"] > 0.0
    assert 0.0 < mf["moment_modification_kc"] <= 1.0

# 3. Tee monosymmetry: stem-in-compression < flange-in-compression (even with identical M_c,Rd)
stocky = dict(section_breadth=180.0, section_depth=160.0, web_thickness=16.0, flange_thickness=18.0, root_radius=12.0, buckling_length_lt=6000.0)
t_fl = tee_bltb(**stocky, bending_direction=1)
t_st = tee_bltb(**stocky, bending_direction=2)
assert math.isclose(t_fl["monosymmetry_parameter_zj"], -t_st["monosymmetry_parameter_zj"], rel_tol=1e-12)
assert t_fl["monosymmetry_parameter_zj"] > 0.0
assert math.isclose(t_fl["bending_resistance"], t_st["bending_resistance"], rel_tol=1e-12)
assert t_st["elastic_critical_moment"] < t_fl["elastic_critical_moment"]
assert t_st["buckling_moment_resistance"] < t_fl["buckling_moment_resistance"]
assert math.isclose(t_fl["minor_bending_resistance"], t_st["minor_bending_resistance"], rel_tol=1e-12)

# Tee monotonicity in L and C_1, plus destabilizing vs stabilizing z_g
t_short = tee_bltb(buckling_length_lt=2000.0)
t_mid = tee_bltb(buckling_length_lt=6000.0)
t_long = tee_bltb(buckling_length_lt=12000.0)
t_c1 = tee_bltb(buckling_length_lt=6000.0, moment_factor_c1=1.88)
assert t_short["buckling_moment_resistance"] >= t_mid["buckling_moment_resistance"] >= t_long["buckling_moment_resistance"] > 0.0
assert t_c1["buckling_moment_resistance"] >= t_mid["buckling_moment_resistance"]
t_stab = tee_bltb(moment_factor_c1=1.127, moment_factor_c2=0.454, load_height_zg=-120.0, moment_factor_c3=0.525)
t_destab = tee_bltb(moment_factor_c1=1.127, moment_factor_c2=0.454, load_height_zg=120.0, moment_factor_c3=0.525)
assert t_stab["buckling_moment_resistance"] > t_destab["buckling_moment_resistance"]

# 4. EHS LTB monotonicity, minor-axis insusceptibility, and h = b reduction to CHS
e_short = ehs_bltb(bending_axis=1, buckling_length_lt=2000.0)
e_mid = ehs_bltb(bending_axis=1, buckling_length_lt=12000.0)
e_long = ehs_bltb(bending_axis=1, buckling_length_lt=24000.0)
e_c1 = ehs_bltb(bending_axis=1, buckling_length_lt=12000.0, moment_factor_c1=1.348)
assert e_short["buckling_moment_resistance"] >= e_mid["buckling_moment_resistance"] >= e_long["buckling_moment_resistance"] > 0.0
assert e_c1["buckling_moment_resistance"] >= e_mid["buckling_moment_resistance"]

e_min = ehs_bltb(bending_axis=2, buckling_length_lt=24000.0)
assert math.isclose(e_min["ltb_reduction_factor"], 1.0, rel_tol=1e-12)
assert math.isclose(e_min["buckling_moment_resistance"], e_min["bending_resistance"], rel_tol=1e-12)

for d, t in ((219.1, 6.3), (508.0, 5.0)):
    e_chs = ehs_bltb(major_outer_diameter=d, minor_outer_diameter=d, wall_thickness=t, buckling_length_lt=20000.0)
    c_chs = chs_bltb(outside_diameter=d, wall_thickness=t)
    assert e_chs["section_class"] == c_chs["section_class"]
    assert math.isclose(e_chs["bending_resistance"], c_chs["bending_resistance"], rel_tol=1e-12)
    assert math.isclose(e_chs["buckling_moment_resistance"], c_chs["buckling_moment_resistance"], rel_tol=1e-12)
    assert math.isclose(e_chs["governing_bending_resistance"], c_chs["governing_bending_resistance"], rel_tol=1e-12)
`;
    const res = spawnSync(python, ['-I', '-X', 'utf8', '-c', script], {
      cwd: tempDir,
      encoding: 'utf8',
    });
    expect(res.status, `${res.stdout}\n${res.stderr}`).toBe(0);
  }, 60_000);
});

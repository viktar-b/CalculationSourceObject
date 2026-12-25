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

const SHARED_EN1993_MODULES = [
  {
    source:
      'standards/en1993/gen1/cen/clauses/material/elastic_constants.cso.py',
    composed: false,
  },
  {
    source: 'standards/en1993/gen1/uk/clauses/national_annex.cso.py',
    composed: true,
  },
  {
    source: 'standards/en1993/gen1/uk/clauses/ltb_curves.cso.py',
    composed: true,
  },
  {
    source: 'standards/en1993/gen1/de/clauses/national_annex.cso.py',
    composed: true,
  },
  {
    source: 'standards/en1993/gen1/cen/clauses/material/yield_strength.cso.py',
    composed: false,
  },
  {
    source:
      'standards/en1993/gen1/cen/clauses/material/hollow_section_strength.cso.py',
    composed: false,
  },
  {
    source: 'standards/en1993/gen1/cen/clauses/plates/internal_element.cso.py',
    composed: false,
  },
  {
    source: 'standards/en1993/gen1/cen/clauses/plates/outstand_element.cso.py',
    composed: false,
  },
  {
    source: 'standards/en1993/gen1/cen/clauses/buckling/perry_robertson.cso.py',
    composed: false,
  },
  {
    source: 'standards/en1993/gen1/cen/clauses/buckling/flexural_member.cso.py',
    composed: true,
  },
  {
    source:
      'standards/en1993/gen1/cen/clauses/buckling/torsional_flexural.cso.py',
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
  composed = false,
) {
  const inputArgs = Object.entries(inputs).flatMap(([key, value]) => [
    '--input',
    `${key}=${value}`,
  ]);
  const rootArgs = composed ? ['--project-root', workCalcs] : [];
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
  tempDir = mkdtempSync(join(tmpdir(), 'cso-en1993-shared-'));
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

describe('EN 1993 CEN clause foundation compile-first and invariant checks', () => {
  test('bindings check and strict lint pass across all EN 1993 CEN clause modules', () => {
    const bindingsCheck = runCso(['bindings', workCalcs, '--check']);
    expect(bindingsCheck.status, bindingsCheck.stderr).toBe(0);

    for (const mod of SHARED_EN1993_MODULES) {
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
      expect(payload.ok).toBe(true);
      expect(payload.counts.error).toBe(0);
      expect(payload.counts.warning).toBe(0);
    }
  }, 60_000);

  test('multi-branch cso verify passes across valid branches of every EN 1993 CEN clause module', () => {
    const validCases: {
      label: string;
      source: string;
      composed?: boolean;
      inputs?: Record<string, number>;
    }[] = [
      {
        label: 'elastic_constants (0-arg)',
        source:
          'standards/en1993/gen1/cen/clauses/material/elastic_constants.cso.py',
      },
      {
        label: 'uk national_annex (0-arg)',
        source: 'standards/en1993/gen1/uk/clauses/national_annex.cso.py',
        composed: true,
      },
      {
        label: 'de national_annex (0-arg)',
        source: 'standards/en1993/gen1/de/clauses/national_annex.cso.py',
        composed: true,
      },
      {
        label: 'uk ltb_curves rolled I/H Cl. 6.3.2.2 general case',
        source: 'standards/en1993/gen1/uk/clauses/ltb_curves.cso.py',
        composed: true,
        inputs: { uk_ltb_profile: 1, depth_to_width_ratio: 2.0, ltb_method: 2 },
      },
      {
        label: 'uk ltb_curves rolled I/H h/b > 3.1 (curve d)',
        source: 'standards/en1993/gen1/uk/clauses/ltb_curves.cso.py',
        composed: true,
        inputs: { uk_ltb_profile: 1, depth_to_width_ratio: 3.4, ltb_method: 1 },
      },
      {
        label: 'uk ltb_curves welded I h/b > 3.1 fallback to Cl. 6.3.2.2',
        source: 'standards/en1993/gen1/uk/clauses/ltb_curves.cso.py',
        composed: true,
        inputs: { uk_ltb_profile: 2, depth_to_width_ratio: 3.4, ltb_method: 1 },
      },
      {
        label: 'uk ltb_curves cold-formed RHS h/b <= 2 (curve c)',
        source: 'standards/en1993/gen1/uk/clauses/ltb_curves.cso.py',
        composed: true,
        inputs: { uk_ltb_profile: 5, depth_to_width_ratio: 2.0, ltb_method: 1 },
      },
      {
        label: 'yield_strength EN 1993-1-1 Table 3.1 EN 10025-2 S355 t<=40mm',
        source:
          'standards/en1993/gen1/cen/clauses/material/yield_strength.cso.py',
        inputs: {
          thickness: 25,
          steel_grade: 355,
          en10025_part: 2,
          strength_source: 2,
        },
      },
      {
        label:
          'yield_strength EN 1993-1-1 Table 3.1 EN 10025-3 S460 40<t<=80mm',
        source:
          'standards/en1993/gen1/cen/clauses/material/yield_strength.cso.py',
        inputs: {
          thickness: 60,
          steel_grade: 460,
          en10025_part: 3,
          strength_source: 2,
        },
      },
      {
        label: 'yield_strength EN 1993-1-1 Table 3.1 EN 10025-4 S420 t<=40mm',
        source:
          'standards/en1993/gen1/cen/clauses/material/yield_strength.cso.py',
        inputs: {
          thickness: 30,
          steel_grade: 420,
          en10025_part: 4,
          strength_source: 2,
        },
      },
      {
        label: 'yield_strength EN 10025-2 S235 thin',
        source:
          'standards/en1993/gen1/cen/clauses/material/yield_strength.cso.py',
        inputs: { thickness: 10, steel_grade: 235, en10025_part: 2 },
      },
      {
        label: 'yield_strength EN 10025-2 S275 <3mm',
        source:
          'standards/en1993/gen1/cen/clauses/material/yield_strength.cso.py',
        inputs: { thickness: 2, steel_grade: 275, en10025_part: 2 },
      },
      {
        label: 'yield_strength EN 10025-2 S355 >100mm',
        source:
          'standards/en1993/gen1/cen/clauses/material/yield_strength.cso.py',
        inputs: { thickness: 120, steel_grade: 355, en10025_part: 2 },
      },
      {
        label: 'yield_strength EN 10025-2 S460 >80mm',
        source:
          'standards/en1993/gen1/cen/clauses/material/yield_strength.cso.py',
        inputs: { thickness: 90, steel_grade: 460, en10025_part: 2 },
      },
      {
        label: 'yield_strength EN 10025-3 S420 >100mm',
        source:
          'standards/en1993/gen1/cen/clauses/material/yield_strength.cso.py',
        inputs: { thickness: 120, steel_grade: 420, en10025_part: 3 },
      },
      {
        label: 'yield_strength EN 10025-4 S275 40<t<=63mm',
        source:
          'standards/en1993/gen1/cen/clauses/material/yield_strength.cso.py',
        inputs: { thickness: 50, steel_grade: 275, en10025_part: 4 },
      },
      {
        label: 'yield_strength EN 10025-4 S460 >100mm',
        source:
          'standards/en1993/gen1/cen/clauses/material/yield_strength.cso.py',
        inputs: { thickness: 120, steel_grade: 460, en10025_part: 4 },
      },
      {
        label: 'hollow_section EN 10210-1 non-alloy S355 <3mm',
        source:
          'standards/en1993/gen1/cen/clauses/material/hollow_section_strength.cso.py',
        inputs: {
          thickness: 2,
          steel_grade: 355,
          manufacturing_process: 1,
          delivery_condition: 1,
        },
      },
      {
        label: 'hollow_section EN 10210-1 non-alloy S235 >40mm',
        source:
          'standards/en1993/gen1/cen/clauses/material/hollow_section_strength.cso.py',
        inputs: {
          thickness: 50,
          steel_grade: 235,
          manufacturing_process: 1,
          delivery_condition: 1,
        },
      },
      {
        label: 'hollow_section EN 10210-1 normalized S460 >40mm',
        source:
          'standards/en1993/gen1/cen/clauses/material/hollow_section_strength.cso.py',
        inputs: {
          thickness: 50,
          steel_grade: 460,
          manufacturing_process: 1,
          delivery_condition: 2,
        },
      },
      {
        label: 'hollow_section EN 10219-1 non-alloy S275 >16mm',
        source:
          'standards/en1993/gen1/cen/clauses/material/hollow_section_strength.cso.py',
        inputs: {
          thickness: 25,
          steel_grade: 275,
          manufacturing_process: 2,
          delivery_condition: 1,
        },
      },
      {
        label: 'hollow_section EN 10219-1 normalized S460 <=16mm',
        source:
          'standards/en1993/gen1/cen/clauses/material/hollow_section_strength.cso.py',
        inputs: {
          thickness: 12,
          steel_grade: 460,
          manufacturing_process: 2,
          delivery_condition: 2,
        },
      },
      {
        label: 'hollow_section EN 10219-1 TMCP S355 >16mm',
        source:
          'standards/en1993/gen1/cen/clauses/material/hollow_section_strength.cso.py',
        inputs: {
          thickness: 25,
          steel_grade: 355,
          manufacturing_process: 2,
          delivery_condition: 3,
        },
      },
      {
        label: 'hollow_section EN 10219-1 TMCP S420 >16mm',
        source:
          'standards/en1993/gen1/cen/clauses/material/hollow_section_strength.cso.py',
        inputs: {
          thickness: 25,
          steel_grade: 420,
          manufacturing_process: 2,
          delivery_condition: 3,
        },
      },
      {
        label: 'internal_element uniform compression slender',
        source:
          'standards/en1993/gen1/cen/clauses/plates/internal_element.cso.py',
        inputs: { slenderness_ratio: 60, stress_ratio: 1 },
      },
      {
        label: 'internal_element pure bending psi=-1',
        source:
          'standards/en1993/gen1/cen/clauses/plates/internal_element.cso.py',
        inputs: { slenderness_ratio: 120, stress_ratio: -1 },
      },
      {
        label: 'internal_element tension-dominated psi=-2',
        source:
          'standards/en1993/gen1/cen/clauses/plates/internal_element.cso.py',
        inputs: { slenderness_ratio: 120, stress_ratio: -2 },
      },
      {
        label: 'outstand_element tip compression psi=0',
        source:
          'standards/en1993/gen1/cen/clauses/plates/outstand_element.cso.py',
        inputs: { slenderness_ratio: 20, stress_ratio: 0, stress_mode: 1 },
      },
      {
        label: 'outstand_element root compression psi=-0.5',
        source:
          'standards/en1993/gen1/cen/clauses/plates/outstand_element.cso.py',
        inputs: { slenderness_ratio: 25, stress_ratio: -0.5, stress_mode: 2 },
      },
      {
        label: 'perry_robertson plateau lambda<=0.2',
        source:
          'standards/en1993/gen1/cen/clauses/buckling/perry_robertson.cso.py',
        inputs: { slenderness: 0.15, imperfection_factor: 0.21 },
      },
      {
        label: 'perry_robertson active buckling',
        source:
          'standards/en1993/gen1/cen/clauses/buckling/perry_robertson.cso.py',
        inputs: { slenderness: 1.4, imperfection_factor: 0.49 },
      },
      {
        label: 'flexural_member stocky plateau',
        source:
          'standards/en1993/gen1/cen/clauses/buckling/flexural_member.cso.py',
        composed: true,
        inputs: { buckling_length: 800, gamma_m1: 1.0 },
      },
      {
        label: 'flexural_member slender custom gamma_M1',
        source:
          'standards/en1993/gen1/cen/clauses/buckling/flexural_member.cso.py',
        composed: true,
        inputs: { buckling_length: 7000, gamma_m1: 1.1 },
      },
      {
        label: 'torsional_flexural doubly symmetric closed (I_w=0, e_sc=0)',
        source:
          'standards/en1993/gen1/cen/clauses/buckling/torsional_flexural.cso.py',
        composed: true,
        inputs: { shear_centre_offset: 0, warping_constant: 0 },
      },
      {
        label: 'torsional_flexural monosymmetric channel',
        source:
          'standards/en1993/gen1/cen/clauses/buckling/torsional_flexural.cso.py',
        composed: true,
        inputs: { shear_centre_offset: 56, warping_constant: 2.19e11 },
      },
      {
        label: 'torsional_flexural monosymmetric angle (I_w=0)',
        source:
          'standards/en1993/gen1/cen/clauses/buckling/torsional_flexural.cso.py',
        composed: true,
        inputs: { shear_centre_offset: 35, warping_constant: 0 },
      },
    ];

    for (const tc of validCases) {
      const outcome = verifyCase(tc.source, tc.inputs ?? {}, tc.composed);
      expect(
        outcome.status,
        `${tc.label} failed: ${JSON.stringify(outcome.parsed.diagnostics)}`,
      ).toBe(0);
      expect(outcome.parsed.ok, tc.label).toBe(true);
      const expectedFormulaStatus = tc.source.endsWith('/national_annex.cso.py')
        ? 'not_applicable'
        : 'passed';
      expect(outcome.parsed.checks.formulaConsistency.status, tc.label).toBe(
        expectedFormulaStatus,
      );
    }
  }, 120_000);

  test('invalid-input bounds, Literal choices, and assert preconditions reject cleanly', () => {
    const invalidCases: {
      label: string;
      source: string;
      composed?: boolean;
      inputs: Record<string, number>;
    }[] = [
      {
        label: 'uk ltb_curves invalid profile choice',
        source: 'standards/en1993/gen1/uk/clauses/ltb_curves.cso.py',
        composed: true,
        inputs: { uk_ltb_profile: 6 },
      },
      {
        label: 'yield_strength Table 3.1 t > 80mm rejected',
        source:
          'standards/en1993/gen1/cen/clauses/material/yield_strength.cso.py',
        inputs: {
          thickness: 90,
          steel_grade: 355,
          en10025_part: 2,
          strength_source: 2,
        },
      },
      {
        label: 'yield_strength Table 3.1 S460 under EN 10025-2 rejected',
        source:
          'standards/en1993/gen1/cen/clauses/material/yield_strength.cso.py',
        inputs: {
          thickness: 20,
          steel_grade: 460,
          en10025_part: 2,
          strength_source: 2,
        },
      },
      {
        label: 'yield_strength thickness <= 0',
        source:
          'standards/en1993/gen1/cen/clauses/material/yield_strength.cso.py',
        inputs: { thickness: 0 },
      },
      {
        label: 'yield_strength S420 under EN 10025-2',
        source:
          'standards/en1993/gen1/cen/clauses/material/yield_strength.cso.py',
        inputs: { steel_grade: 420, en10025_part: 2 },
      },
      {
        label: 'yield_strength S235 under EN 10025-3',
        source:
          'standards/en1993/gen1/cen/clauses/material/yield_strength.cso.py',
        inputs: { steel_grade: 235, en10025_part: 3 },
      },
      {
        label: 'yield_strength S460 under EN 10025-2 with t < 3 mm',
        source:
          'standards/en1993/gen1/cen/clauses/material/yield_strength.cso.py',
        inputs: { thickness: 2.0, steel_grade: 460, en10025_part: 2 },
      },
      {
        label: 'hollow_section EN 10219 t > 40mm',
        source:
          'standards/en1993/gen1/cen/clauses/material/hollow_section_strength.cso.py',
        inputs: { thickness: 45, manufacturing_process: 2 },
      },
      {
        label: 'hollow_section EN 10210 TMCP rejected',
        source:
          'standards/en1993/gen1/cen/clauses/material/hollow_section_strength.cso.py',
        inputs: { manufacturing_process: 1, delivery_condition: 3 },
      },
      {
        label: 'hollow_section non-alloy S460 rejected',
        source:
          'standards/en1993/gen1/cen/clauses/material/hollow_section_strength.cso.py',
        inputs: { delivery_condition: 1, steel_grade: 460 },
      },
      {
        label: 'hollow_section EN 10219 S420NH rejected',
        source:
          'standards/en1993/gen1/cen/clauses/material/hollow_section_strength.cso.py',
        inputs: {
          manufacturing_process: 2,
          delivery_condition: 2,
          steel_grade: 420,
        },
      },
      {
        label: 'internal_element stress_ratio out of bounds',
        source:
          'standards/en1993/gen1/cen/clauses/plates/internal_element.cso.py',
        inputs: { stress_ratio: 1.5 },
      },
      {
        label: 'outstand_element root compression psi < -1',
        source:
          'standards/en1993/gen1/cen/clauses/plates/outstand_element.cso.py',
        inputs: { stress_mode: 2, stress_ratio: -1.5 },
      },
      {
        label: 'perry_robertson negative slenderness',
        source:
          'standards/en1993/gen1/cen/clauses/buckling/perry_robertson.cso.py',
        inputs: { slenderness: -0.1 },
      },
      {
        label: 'flexural_member zero gamma_m1',
        source:
          'standards/en1993/gen1/cen/clauses/buckling/flexural_member.cso.py',
        composed: true,
        inputs: { gamma_m1: 0 },
      },
      {
        label: 'torsional_flexural negative shear_centre_offset',
        source:
          'standards/en1993/gen1/cen/clauses/buckling/torsional_flexural.cso.py',
        composed: true,
        inputs: { shear_centre_offset: -1 },
      },
    ];

    for (const tc of invalidCases) {
      const outcome = verifyCase(tc.source, tc.inputs, tc.composed);
      expect(outcome.status, `${tc.label} should reject`).not.toBe(0);
      expect(outcome.parsed.ok, `${tc.label} should report ok=false`).toBe(
        false,
      );
    }
  }, 120_000);

  test('non-duplicative physics invariants hold across parameter sweeps', () => {
    const invariantScript = `
import math
import sys

sys.path.insert(0, ${JSON.stringify(workCalcs)})

from _cso_bindings.standards.en1993.gen1.cen.clauses.material.elastic_constants import calculate as elastic_constants
from _cso_bindings.standards.en1993.gen1.uk.clauses.national_annex import calculate as uk_national_annex
from _cso_bindings.standards.en1993.gen1.uk.clauses.ltb_curves import calculate as uk_ltb_curves
from _cso_bindings.standards.en1993.gen1.de.clauses.national_annex import calculate as de_national_annex
from _cso_bindings.standards.en1993.gen1.cen.clauses.material.yield_strength import calculate as yield_strength
from _cso_bindings.standards.en1993.gen1.cen.clauses.material.hollow_section_strength import calculate as hollow_strength
from _cso_bindings.standards.en1993.gen1.cen.clauses.plates.internal_element import calculate as internal_element
from _cso_bindings.standards.en1993.gen1.cen.clauses.plates.outstand_element import calculate as outstand_element
from _cso_bindings.standards.en1993.gen1.cen.clauses.buckling.perry_robertson import calculate as perry_robertson
from _cso_bindings.standards.en1993.gen1.cen.clauses.buckling.flexural_member import calculate as flexural_member
from _cso_bindings.standards.en1993.gen1.cen.clauses.buckling.torsional_flexural import calculate as torsional_flexural
from _cso_bindings.standards.en1993.gen1.cen.assemblies.hot_rolled_i.compression import calculate as hri_compression

# 1. Elastic constants physical ordering
ec = elastic_constants()
assert ec["young_modulus"] > ec["shear_modulus"] > 0
assert 0 < ec["poisson_ratio"] < 0.5
assert ec["density"] > 0
assert ec["thermal_expansion_coefficient"] > 0

# 2. UK & Germany (DIN) National Annex physical bounds, exact NDPs, and ADR-0019 Class 1 composition proof
uk_na = uk_national_annex()
assert math.isclose(uk_na["gamma_m0"], 1.0, rel_tol=1e-12)
assert math.isclose(uk_na["gamma_m1"], 1.0, rel_tol=1e-12)
assert math.isclose(uk_na["gamma_m2"], 1.1, rel_tol=1e-12)
assert math.isclose(uk_na["eta_shear"], 1.0, rel_tol=1e-12)
assert math.isclose(uk_na["lambda_lt_0_rolled"], 0.4, rel_tol=1e-12)
assert math.isclose(uk_na["beta_lt_rolled"], 0.75, rel_tol=1e-12)
assert math.isclose(uk_na["lambda_lt_0_welded"], 0.2, rel_tol=1e-12)
assert math.isclose(uk_na["beta_lt_welded"], 1.0, rel_tol=1e-12)
assert uk_na["gamma_m1_shell"] >= 1.0

# UK NA.2.17 LTB curves: rolled Cl. 6.3.2.3 vs Cl. 6.3.2.2 general case vs welded NA.2.17(b)
uk_ltb_rolled = uk_ltb_curves(uk_ltb_profile=1, depth_to_width_ratio=2.0, ltb_method=1)
assert uk_ltb_rolled["active_ltb_method"] == 1
assert math.isclose(uk_ltb_rolled["lambda_lt_0"], 0.4, rel_tol=1e-12)
assert math.isclose(uk_ltb_rolled["beta_lt"], 0.75, rel_tol=1e-12)
uk_ltb_rolled_gen = uk_ltb_curves(uk_ltb_profile=1, depth_to_width_ratio=2.0, ltb_method=2)
assert uk_ltb_rolled_gen["active_ltb_method"] == 2
assert math.isclose(uk_ltb_rolled_gen["lambda_lt_0"], 0.2, rel_tol=1e-12)
assert math.isclose(uk_ltb_rolled_gen["beta_lt"], 1.0, rel_tol=1e-12)
uk_ltb_welded = uk_ltb_curves(uk_ltb_profile=2, depth_to_width_ratio=2.0, ltb_method=1)
assert uk_ltb_welded["active_ltb_method"] == 1
assert math.isclose(uk_ltb_welded["lambda_lt_0"], 0.2, rel_tol=1e-12)
assert math.isclose(uk_ltb_welded["beta_lt"], 1.0, rel_tol=1e-12)

de_na = de_national_annex()
assert math.isclose(de_na["gamma_m0"], 1.0, rel_tol=1e-12)
assert math.isclose(de_na["gamma_m1"], 1.1, rel_tol=1e-12)
assert math.isclose(de_na["gamma_m2"], 1.25, rel_tol=1e-12)
assert math.isclose(de_na["eta_shear"], 1.2, rel_tol=1e-12)
assert math.isclose(de_na["lambda_lt_0"], 0.4, rel_tol=1e-12)
assert math.isclose(de_na["beta_lt"], 0.75, rel_tol=1e-12)
assert de_na["gamma_m1_shell"] >= 1.0

# Germany DIN composition proof (ADR-0019 Class 1): feed DIN gamma_m1 = 1.1 into pure CEN assemblies
nb_cen_member = flexural_member(buckling_length=5000.0)["buckling_resistance"]
nb_de_member = flexural_member(buckling_length=5000.0, gamma_m1=de_na["gamma_m1"])["buckling_resistance"]
assert math.isclose(nb_de_member, nb_cen_member / 1.1, rel_tol=1e-12)

hri_cen = hri_compression(buckling_length_y=4500.0, buckling_length_z=4500.0, buckling_length_t=4500.0)
hri_de = hri_compression(
    buckling_length_y=4500.0,
    buckling_length_z=4500.0,
    buckling_length_t=4500.0,
    gamma_m0=de_na["gamma_m0"],
    gamma_m1=de_na["gamma_m1"],
)
assert math.isclose(
    hri_de["governing_buckling_resistance"],
    hri_cen["governing_buckling_resistance"] / 1.1,
    rel_tol=1e-12,
)

# 3. EN 10025 product standard AND EN 1993-1-1:2005+AC:2009 Table 3.1 exact values and monotonicity
table_3_1_expected = {
    (2, 235): ((235.0, 360.0), (215.0, 360.0)),
    (2, 275): ((275.0, 430.0), (255.0, 410.0)),
    (2, 355): ((355.0, 490.0), (335.0, 470.0)),
    (3, 275): ((275.0, 390.0), (255.0, 370.0)),
    (3, 355): ((355.0, 490.0), (335.0, 470.0)),
    (3, 420): ((420.0, 520.0), (390.0, 520.0)),
    (3, 460): ((460.0, 540.0), (430.0, 540.0)),
    (4, 275): ((275.0, 370.0), (255.0, 360.0)),
    (4, 355): ((355.0, 470.0), (335.0, 450.0)),
    (4, 420): ((420.0, 520.0), (390.0, 500.0)),
    (4, 460): ((460.0, 540.0), (430.0, 530.0)),
}
for (part, grade), ((fy_40, fu_40), (fy_80, fu_80)) in table_3_1_expected.items():
    r_thin = yield_strength(thickness=40.0, steel_grade=grade, en10025_part=part, strength_source=2)
    r_thick = yield_strength(thickness=80.0, steel_grade=grade, en10025_part=part, strength_source=2)
    assert math.isclose(r_thin["yield_strength"], fy_40, rel_tol=1e-12)
    assert math.isclose(r_thin["ultimate_strength"], fu_40, rel_tol=1e-12)
    assert math.isclose(r_thick["yield_strength"], fy_80, rel_tol=1e-12)
    assert math.isclose(r_thick["ultimate_strength"], fu_80, rel_tol=1e-12)
    assert r_thick["yield_strength"] <= r_thin["yield_strength"]
    assert r_thick["ultimate_strength"] <= r_thin["ultimate_strength"]
en10025_valid = [
    (2, 235), (2, 275), (2, 355), (2, 460),
    (3, 275), (3, 355), (3, 420), (3, 460),
    (4, 275), (4, 355), (4, 420), (4, 460),
]
for part, grade in en10025_valid:
    prev_fy = float("inf")
    prev_fu = float("inf")
    min_t = 3.0 if (part, grade) == (2, 460) else 2.0
    for t in (min_t, 10.0, 25.0, 50.0, 70.0, 90.0, 120.0):
        res = yield_strength(thickness=t, steel_grade=grade, en10025_part=part)
        fy, fu = res["yield_strength"], res["ultimate_strength"]
        assert fu > fy > 0
        assert fy <= prev_fy
        assert fu <= prev_fu
        prev_fy, prev_fu = fy, fu

# 4. EN 10210-1 & EN 10219-1 hollow section strength monotonicity and ordering
HOT_FINISHED = 1
COLD_FORMED = 2
NON_ALLOY = 1
NORMALIZED = 2
TMCP = 3

hollow_valid = [
    (HOT_FINISHED, NON_ALLOY, 235, (2.0, 10.0, 25.0, 50.0)),
    (HOT_FINISHED, NON_ALLOY, 275, (2.0, 10.0, 25.0, 50.0)),
    (HOT_FINISHED, NON_ALLOY, 355, (2.0, 10.0, 25.0, 50.0)),
    (HOT_FINISHED, NORMALIZED, 275, (2.0, 10.0, 25.0, 50.0)),
    (HOT_FINISHED, NORMALIZED, 355, (2.0, 10.0, 25.0, 50.0)),
    (HOT_FINISHED, NORMALIZED, 420, (2.0, 10.0, 25.0, 50.0)),
    (HOT_FINISHED, NORMALIZED, 460, (2.0, 10.0, 25.0, 50.0)),
    (COLD_FORMED, NON_ALLOY, 235, (2.0, 10.0, 25.0)),
    (COLD_FORMED, NON_ALLOY, 275, (2.0, 10.0, 25.0)),
    (COLD_FORMED, NON_ALLOY, 355, (2.0, 10.0, 25.0)),
    (COLD_FORMED, NORMALIZED, 275, (2.0, 10.0, 25.0)),
    (COLD_FORMED, NORMALIZED, 355, (2.0, 10.0, 25.0)),
    (COLD_FORMED, NORMALIZED, 460, (2.0, 10.0, 25.0)),
    (COLD_FORMED, TMCP, 275, (2.0, 10.0, 25.0)),
    (COLD_FORMED, TMCP, 355, (2.0, 10.0, 25.0)),
    (COLD_FORMED, TMCP, 420, (2.0, 10.0, 25.0)),
    (COLD_FORMED, TMCP, 460, (2.0, 10.0, 25.0)),
]
for proc, deliv, grade, thicknesses in hollow_valid:
    prev_fy = float("inf")
    prev_fu = float("inf")
    for t in thicknesses:
        res = hollow_strength(
            thickness=t,
            steel_grade=grade,
            manufacturing_process=proc,
            delivery_condition=deliv,
        )
        fy, fu = res["yield_strength"], res["ultimate_strength"]
        assert fu > fy > 0
        assert fy <= prev_fy
        assert fu <= prev_fu
        prev_fy, prev_fu = fy, fu

# 5. Perry-Robertson bounds and monotonicity in slenderness and imperfection
for alpha in (0.13, 0.21, 0.34, 0.49, 0.76):
    prev_chi = 1.0
    for lam in (0.0, 0.1, 0.2, 0.5, 1.0, 1.5, 2.5, 4.0):
        chi = perry_robertson(slenderness=lam, imperfection_factor=alpha)["reduction_factor"]
        assert 0.0 < chi <= 1.0
        assert chi <= prev_chi
        prev_chi = chi

prev_chi = 1.0
for alpha in (0.13, 0.21, 0.34, 0.49, 0.76):
    chi = perry_robertson(slenderness=1.0, imperfection_factor=alpha)["reduction_factor"]
    assert chi <= prev_chi
    prev_chi = chi

# 6. Flexural member monotonicity in buckling length and gamma_M1
prev_nb = float("inf")
for length in (1000.0, 2500.0, 5000.0, 10000.0):
    res = flexural_member(buckling_length=length)
    assert 0.0 < res["reduction_factor"] <= 1.0
    assert res["buckling_resistance"] <= prev_nb
    prev_nb = res["buckling_resistance"]

nb_low_gamma = flexural_member(buckling_length=5000.0, gamma_m1=1.0)["buckling_resistance"]
nb_high_gamma = flexural_member(buckling_length=5000.0, gamma_m1=1.2)["buckling_resistance"]
assert nb_high_gamma < nb_low_gamma

# 7. Torsional-flexural bounds, coupling monotonicity, and doubly-symmetric limit
n_cr_f = 2.45e7
prev_beta = float("inf")
prev_ncr_tf = float("inf")
for offset in (0.0, 20.0, 60.0, 120.0):
    res = torsional_flexural(
        shear_centre_offset=offset,
        elastic_critical_flexural_force=n_cr_f,
    )
    assert 0.0 < res["torsional_reduction_factor"] <= 1.0
    assert 0.0 < res["torsional_flexural_reduction_factor"] <= 1.0
    assert 0.0 < res["monosymmetry_coupling_factor"] <= 1.0
    assert res["elastic_critical_torsional_flexural_force"] <= min(n_cr_f, res["elastic_critical_torsional_force"]) + 1e-6
    assert res["torsional_flexural_buckling_resistance"] <= res["torsional_buckling_resistance"] + 1e-9
    assert res["monosymmetry_coupling_factor"] < prev_beta
    assert res["elastic_critical_torsional_flexural_force"] <= prev_ncr_tf + 1e-6
    prev_beta = res["monosymmetry_coupling_factor"]
    prev_ncr_tf = res["elastic_critical_torsional_flexural_force"]

sym = torsional_flexural(shear_centre_offset=0.0, elastic_critical_flexural_force=n_cr_f)
assert math.isclose(sym["monosymmetry_coupling_factor"], 1.0, rel_tol=1e-12)
assert math.isclose(
    sym["elastic_critical_torsional_flexural_force"],
    min(n_cr_f, sym["elastic_critical_torsional_force"]),
    rel_tol=1e-12,
)

# 8. Plate reduction bounds and monotonicity in slenderness ratio
for psi in (1.0, 0.0, -1.0):
    prev_rho = 1.0
    for ct in (10.0, 30.0, 60.0, 120.0):
        rho = internal_element(slenderness_ratio=ct, stress_ratio=psi)["reduction_factor"]
        assert 0.0 < rho <= 1.0
        assert rho <= prev_rho
        prev_rho = rho

for mode in (1, 2):
    prev_rho = 1.0
    for ct in (5.0, 12.0, 25.0, 50.0):
        rho = outstand_element(slenderness_ratio=ct, stress_mode=mode, stress_ratio=1.0)["reduction_factor"]
        assert 0.0 < rho <= 1.0
        assert rho <= prev_rho
        prev_rho = rho
`;

    const res = spawnSync(python, ['-c', invariantScript], {
      cwd: tempDir,
      encoding: 'utf8',
    });
    expect(res.status, `${res.stdout}\n${res.stderr}`).toBe(0);
  }, 30_000);
});

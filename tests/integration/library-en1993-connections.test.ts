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

const CONNECTION_MODULES = [
  'standards/en1993/gen1/cen/clauses/national_annex.cso.py',
  'standards/en1993/gen1/cen/clauses/material/weld_correlation.cso.py',
  'standards/en1993/gen1/cen/clauses/connections/bolt_nonpreloaded.cso.py',
  'standards/en1993/gen1/cen/clauses/connections/bolt_preloaded.cso.py',
  'standards/en1993/gen1/cen/clauses/connections/fillet_weld.cso.py',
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
    ...inputArgs,
    '--format',
    'json',
  ]);
  const parsed = CommandReportSchema.parse(JSON.parse(res.stdout));
  return { status: res.status, stderr: res.stderr, parsed };
}

beforeAll(() => {
  tempDir = mkdtempSync(join(tmpdir(), 'cso-en1993-connections-'));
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

describe('EN 1993-1-8 connections compile-first and invariant checks', () => {
  test('bindings check and strict lint pass across all EN 1993-1-8 connection modules', () => {
    const bindingsCheck = runCso(['bindings', workCalcs, '--check']);
    expect(bindingsCheck.status, bindingsCheck.stderr).toBe(0);

    for (const source of CONNECTION_MODULES) {
      const lint = runCso([
        'lint',
        join(workCalcs, source),
        '--strict',
        '--json',
      ]);
      expect(lint.status, `${source}: ${lint.stdout}\n${lint.stderr}`).toBe(0);
      const payload = JSON.parse(lint.stdout) as {
        ok: boolean;
        counts: { error: number; warning: number };
      };
      expect(payload.ok).toBe(true);
      expect(payload.counts.error).toBe(0);
      expect(payload.counts.warning).toBe(0);
    }
  }, 60_000);

  test('multi-branch cso verify passes across valid branches of all EN 1993-1-8 connection modules', () => {
    const validCases: {
      label: string;
      source: string;
      inputs?: Record<string, number>;
    }[] = [
      // National Annex (UK NA & CEN)
      {
        label: 'national_annex UK NA',
        source: 'standards/en1993/gen1/cen/clauses/national_annex.cso.py',
        inputs: { national_annex: 1 },
      },
      {
        label: 'national_annex CEN',
        source: 'standards/en1993/gen1/cen/clauses/national_annex.cso.py',
        inputs: { national_annex: 2 },
      },
      // Weld correlation factor beta_w across all 5 steel grades
      {
        label: 'weld_correlation S235',
        source:
          'standards/en1993/gen1/cen/clauses/material/weld_correlation.cso.py',
        inputs: { steel_grade: 235 },
      },
      {
        label: 'weld_correlation S275',
        source:
          'standards/en1993/gen1/cen/clauses/material/weld_correlation.cso.py',
        inputs: { steel_grade: 275 },
      },
      {
        label: 'weld_correlation S355',
        source:
          'standards/en1993/gen1/cen/clauses/material/weld_correlation.cso.py',
        inputs: { steel_grade: 355 },
      },
      {
        label: 'weld_correlation S420',
        source:
          'standards/en1993/gen1/cen/clauses/material/weld_correlation.cso.py',
        inputs: { steel_grade: 420 },
      },
      {
        label: 'weld_correlation S460',
        source:
          'standards/en1993/gen1/cen/clauses/material/weld_correlation.cso.py',
        inputs: { steel_grade: 460 },
      },
      // Non-preloaded bolts: all bolt classes, head types, shear planes, bearing positions
      {
        label: 'bolt_nonpreloaded Class 4.6 hex threads end/edge',
        source:
          'standards/en1993/gen1/cen/clauses/connections/bolt_nonpreloaded.cso.py',
        inputs: {
          bolt_class: 46,
          bolt_head_type: 1,
          shear_plane_location: 1,
          bolt_load_position: 1,
          bolt_edge_position: 1,
        },
      },
      {
        label: 'bolt_nonpreloaded Class 5.6 countersunk shank inner/edge',
        source:
          'standards/en1993/gen1/cen/clauses/connections/bolt_nonpreloaded.cso.py',
        inputs: {
          bolt_class: 56,
          bolt_head_type: 2,
          shear_plane_location: 2,
          bolt_load_position: 2,
          bolt_edge_position: 1,
          number_of_shear_planes: 2,
        },
      },
      {
        label: 'bolt_nonpreloaded Class 8.8 hex threads inner/inner',
        source:
          'standards/en1993/gen1/cen/clauses/connections/bolt_nonpreloaded.cso.py',
        inputs: {
          bolt_class: 88,
          bolt_head_type: 1,
          shear_plane_location: 1,
          bolt_load_position: 2,
          bolt_edge_position: 2,
        },
      },
      {
        label: 'bolt_nonpreloaded Class 10.9 countersunk threads (alpha_v=0.5)',
        source:
          'standards/en1993/gen1/cen/clauses/connections/bolt_nonpreloaded.cso.py',
        inputs: {
          bolt_class: 109,
          bolt_head_type: 2,
          shear_plane_location: 1,
          bolt_load_position: 1,
          bolt_edge_position: 2,
        },
      },
      {
        label: 'bolt_nonpreloaded Class 10.9 hex shank (alpha_v=0.6)',
        source:
          'standards/en1993/gen1/cen/clauses/connections/bolt_nonpreloaded.cso.py',
        inputs: {
          bolt_class: 109,
          bolt_head_type: 1,
          shear_plane_location: 2,
          bolt_load_position: 1,
          bolt_edge_position: 1,
          gamma_m2: 1.25,
        },
      },
      // Preloaded HSFG bolts: both bolt classes, both slip categories, all 5 hole types, tension regimes
      {
        label: 'bolt_preloaded Class 8.8 Cat B (SLS) normal hole',
        source:
          'standards/en1993/gen1/cen/clauses/connections/bolt_preloaded.cso.py',
        inputs: {
          bolt_class: 88,
          slip_category: 1,
          hole_type: 1,
          applied_tension: 0,
        },
      },
      {
        label:
          'bolt_preloaded Class 8.8 Cat C (ULS) oversized hole double face',
        source:
          'standards/en1993/gen1/cen/clauses/connections/bolt_preloaded.cso.py',
        inputs: {
          bolt_class: 88,
          slip_category: 2,
          hole_type: 2,
          friction_surfaces: 2,
          applied_tension: 40,
        },
      },
      {
        label: 'bolt_preloaded Class 10.9 Cat B long slotted perp',
        source:
          'standards/en1993/gen1/cen/clauses/connections/bolt_preloaded.cso.py',
        inputs: {
          bolt_class: 109,
          slip_category: 1,
          hole_type: 3,
          applied_tension: 50,
        },
      },
      {
        label: 'bolt_preloaded Class 10.9 Cat C short slotted parallel',
        source:
          'standards/en1993/gen1/cen/clauses/connections/bolt_preloaded.cso.py',
        inputs: {
          bolt_class: 109,
          slip_category: 2,
          hole_type: 4,
          applied_tension: 30,
        },
      },
      {
        label:
          'bolt_preloaded Class 8.8 Cat C long slotted parallel clamping-lost',
        source:
          'standards/en1993/gen1/cen/clauses/connections/bolt_preloaded.cso.py',
        inputs: {
          bolt_class: 88,
          slip_category: 2,
          hole_type: 5,
          applied_tension: 250,
        },
      },
      // Fillet welds: simplified + directional (tensile, zero, and compressive sigma_perp)
      {
        label: 'fillet_weld tensile normal stress',
        source:
          'standards/en1993/gen1/cen/clauses/connections/fillet_weld.cso.py',
        inputs: {
          throat_thickness: 6,
          effective_length: 120,
          ultimate_strength: 470,
          correlation_factor: 0.9,
          gamma_m2: 1.25,
          applied_weld_force: 90,
          normal_stress_perp: 110,
          shear_stress_perp: 65,
          shear_stress_parallel: 55,
        },
      },
      {
        label: 'fillet_weld compressive normal stress',
        source:
          'standards/en1993/gen1/cen/clauses/connections/fillet_weld.cso.py',
        inputs: {
          throat_thickness: 8,
          effective_length: 200,
          ultimate_strength: 360,
          correlation_factor: 0.8,
          gamma_m2: 1.25,
          applied_weld_force: 150,
          normal_stress_perp: -120,
          shear_stress_perp: 40,
          shear_stress_parallel: 80,
        },
      },
      {
        label: 'fillet_weld pure parallel shear',
        source:
          'standards/en1993/gen1/cen/clauses/connections/fillet_weld.cso.py',
        inputs: {
          throat_thickness: 4,
          effective_length: 80,
          ultimate_strength: 540,
          correlation_factor: 1.0,
          gamma_m2: 1.25,
          applied_weld_force: 0,
          normal_stress_perp: 0,
          shear_stress_perp: 0,
          shear_stress_parallel: 140,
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
  }, 120_000);

  test('invalid-input bounds, Literal choices, and assert preconditions reject cleanly', () => {
    const invalidCases: {
      label: string;
      source: string;
      inputs: Record<string, number>;
    }[] = [
      {
        label: 'weld_correlation invalid steel grade',
        source:
          'standards/en1993/gen1/cen/clauses/material/weld_correlation.cso.py',
        inputs: { steel_grade: 500 },
      },
      {
        label: 'bolt_nonpreloaded invalid bolt class',
        source:
          'standards/en1993/gen1/cen/clauses/connections/bolt_nonpreloaded.cso.py',
        inputs: { bolt_class: 68 },
      },
      {
        label: 'bolt_nonpreloaded invalid head type',
        source:
          'standards/en1993/gen1/cen/clauses/connections/bolt_nonpreloaded.cso.py',
        inputs: { bolt_head_type: 3 },
      },
      {
        label: 'bolt_nonpreloaded hole_diameter <= bolt_diameter',
        source:
          'standards/en1993/gen1/cen/clauses/connections/bolt_nonpreloaded.cso.py',
        inputs: { bolt_diameter: 20, hole_diameter: 20 },
      },
      {
        label: 'bolt_nonpreloaded tensile_stress_area exceeds shank area',
        source:
          'standards/en1993/gen1/cen/clauses/connections/bolt_nonpreloaded.cso.py',
        inputs: { bolt_diameter: 20, tensile_stress_area: 320 },
      },
      {
        label: 'bolt_nonpreloaded end_distance below Table 3.3 minimum',
        source:
          'standards/en1993/gen1/cen/clauses/connections/bolt_nonpreloaded.cso.py',
        inputs: { hole_diameter: 22, end_distance: 20 },
      },
      {
        label: 'bolt_nonpreloaded edge_distance below Table 3.3 minimum',
        source:
          'standards/en1993/gen1/cen/clauses/connections/bolt_nonpreloaded.cso.py',
        inputs: { hole_diameter: 22, edge_distance: 20 },
      },
      {
        label: 'bolt_nonpreloaded spacing_parallel below Table 3.3 minimum',
        source:
          'standards/en1993/gen1/cen/clauses/connections/bolt_nonpreloaded.cso.py',
        inputs: { hole_diameter: 22, spacing_parallel: 40 },
      },
      {
        label:
          'bolt_nonpreloaded spacing_perpendicular below Table 3.3 minimum',
        source:
          'standards/en1993/gen1/cen/clauses/connections/bolt_nonpreloaded.cso.py',
        inputs: { hole_diameter: 22, spacing_perpendicular: 45 },
      },
      {
        label: 'bolt_nonpreloaded zero gamma_m2',
        source:
          'standards/en1993/gen1/cen/clauses/connections/bolt_nonpreloaded.cso.py',
        inputs: { gamma_m2: 0 },
      },
      {
        label: 'bolt_preloaded non-HSFG class 4.6 rejected',
        source:
          'standards/en1993/gen1/cen/clauses/connections/bolt_preloaded.cso.py',
        inputs: { bolt_class: 46 },
      },
      {
        label: 'bolt_preloaded invalid hole type',
        source:
          'standards/en1993/gen1/cen/clauses/connections/bolt_preloaded.cso.py',
        inputs: { hole_type: 6 },
      },
      {
        label: 'bolt_preloaded zero slip_factor',
        source:
          'standards/en1993/gen1/cen/clauses/connections/bolt_preloaded.cso.py',
        inputs: { slip_factor: 0 },
      },
      {
        label: 'bolt_preloaded zero friction_surfaces',
        source:
          'standards/en1993/gen1/cen/clauses/connections/bolt_preloaded.cso.py',
        inputs: { friction_surfaces: 0 },
      },
      {
        label: 'bolt_preloaded negative applied_tension',
        source:
          'standards/en1993/gen1/cen/clauses/connections/bolt_preloaded.cso.py',
        inputs: { applied_tension: -5 },
      },
      {
        label: 'fillet_weld zero throat_thickness',
        source:
          'standards/en1993/gen1/cen/clauses/connections/fillet_weld.cso.py',
        inputs: { throat_thickness: 0 },
      },
      {
        label: 'fillet_weld correlation_factor > 1.0',
        source:
          'standards/en1993/gen1/cen/clauses/connections/fillet_weld.cso.py',
        inputs: { correlation_factor: 1.1 },
      },
      {
        label: 'fillet_weld zero gamma_m2',
        source:
          'standards/en1993/gen1/cen/clauses/connections/fillet_weld.cso.py',
        inputs: { gamma_m2: 0 },
      },
      {
        label: 'fillet_weld negative applied_weld_force',
        source:
          'standards/en1993/gen1/cen/clauses/connections/fillet_weld.cso.py',
        inputs: { applied_weld_force: -1 },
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

  test('non-duplicative physics invariants hold across parameter sweeps', () => {
    const invariantScript = `
import math
import sys

sys.path.insert(0, ${JSON.stringify(workCalcs)})

from _cso_bindings.standards.en1993.gen1.cen.clauses.national_annex import calculate as national_annex
from _cso_bindings.standards.en1993.gen1.cen.clauses.material.weld_correlation import calculate as weld_correlation
from _cso_bindings.standards.en1993.gen1.cen.clauses.connections.bolt_nonpreloaded import calculate as bolt_nonpreloaded
from _cso_bindings.standards.en1993.gen1.cen.clauses.connections.bolt_preloaded import calculate as bolt_preloaded
from _cso_bindings.standards.en1993.gen1.cen.clauses.connections.fillet_weld import calculate as fillet_weld

# 1. National Annex connection partial factor ordering and bounds
for na in (1, 2):
    factors = national_annex(national_annex=na)
    assert factors["gamma_m2_connections"] >= factors["gamma_m2"] >= 1.0
    assert factors["gamma_m3"] > factors["gamma_m3_ser"] >= 1.0

# 2. Weld correlation factor beta_w bounds and grade monotonicity
prev_bw = 0.0
for grade in (235, 275, 355, 420, 460):
    bw = weld_correlation(steel_grade=grade)["correlation_factor"]
    assert 0.0 < bw <= 1.0
    assert bw >= prev_bw
    prev_bw = bw

# 3. Non-preloaded bolt invariants
prev_ft = 0.0
prev_fv = 0.0
for cls in (46, 56, 88, 109):
    hex_thr = bolt_nonpreloaded(bolt_class=cls, bolt_head_type=1, shear_plane_location=1)
    csk_thr = bolt_nonpreloaded(bolt_class=cls, bolt_head_type=2, shear_plane_location=1)
    hex_shk = bolt_nonpreloaded(bolt_class=cls, bolt_head_type=1, shear_plane_location=2)

    # Countersunk head tension resistance strictly below hexagonal head
    assert 0.0 < csk_thr["tension_resistance"] < hex_thr["tension_resistance"]
    # Shear plane through unthreaded shank strictly stronger than through threads
    assert 0.0 < hex_thr["shear_resistance"] < hex_shk["shear_resistance"]
    # Resistances increase strictly with bolt class
    assert hex_thr["tension_resistance"] > prev_ft
    assert hex_thr["shear_resistance"] > prev_fv
    prev_ft = hex_thr["tension_resistance"]
    prev_fv = hex_thr["shear_resistance"]

# Double shear plane scales shear resistance by 2x
single_plane = bolt_nonpreloaded(number_of_shear_planes=1)
double_plane = bolt_nonpreloaded(number_of_shear_planes=2)
assert math.isclose(double_plane["shear_resistance"], 2.0 * single_plane["shear_resistance"], rel_tol=1e-12)

# Bearing and punching shear scale linearly with plate thickness
thin = bolt_nonpreloaded(plate_thickness=8.0)
thick = bolt_nonpreloaded(plate_thickness=16.0)
assert math.isclose(thick["bearing_resistance"], 2.0 * thin["bearing_resistance"], rel_tol=1e-12)
assert math.isclose(thick["punching_shear_resistance"], 2.0 * thin["punching_shear_resistance"], rel_tol=1e-12)

# Bearing resistance non-decreasing with end/edge distance
prev_fb = 0.0
for e1 in (27.0, 35.0, 55.0, 80.0):
    fb = bolt_nonpreloaded(bolt_load_position=1, end_distance=e1)["bearing_resistance"]
    assert fb >= prev_fb
    prev_fb = fb

# All bolt resistances decrease strictly when gamma_M2 increases
low_g = bolt_nonpreloaded(gamma_m2=1.1)
high_g = bolt_nonpreloaded(gamma_m2=1.5)
for key in ("shear_resistance", "tension_resistance", "bearing_resistance", "punching_shear_resistance"):
    assert high_g[key] < low_g[key]

# Combined interaction reduces to shear utilization at zero tension and grows with tension
pure_shear = bolt_nonpreloaded(applied_shear=40.0, applied_tension=0.0)
combined = bolt_nonpreloaded(applied_shear=40.0, applied_tension=30.0)
assert math.isclose(pure_shear["combined_shear_tension_ratio"], pure_shear["shear_utilization"], rel_tol=1e-12)
assert combined["combined_shear_tension_ratio"] > pure_shear["combined_shear_tension_ratio"]

# 4. Preloaded HSFG bolt invariants
p88 = bolt_preloaded(bolt_class=88, slip_category=2, applied_tension=0.0)
p109 = bolt_preloaded(bolt_class=109, slip_category=2, applied_tension=0.0)
assert p109["preload_force"] > p88["preload_force"] > 0.0
assert p88["slip_resistance_sls"] > p88["slip_resistance_uls"] > 0.0
assert math.isclose(p88["tension_reduced_slip_resistance"], p88["slip_resistance_uls"], rel_tol=1e-12)

p88_sls = bolt_preloaded(bolt_class=88, slip_category=1, applied_tension=0.0)
assert math.isclose(p88_sls["tension_reduced_slip_resistance"], p88_sls["slip_resistance_sls"], rel_tol=1e-12)

# Tension-reduced slip resistance decreases strictly linearly with F_t,Ed in the active clamping range
tensions = (0.0, 20.0, 40.0, 60.0, 80.0)
for cat in (1, 2):
    vals = [
        bolt_preloaded(bolt_class=88, slip_category=cat, applied_tension=t)["tension_reduced_slip_resistance"]
        for t in tensions
    ]
    drops = [vals[i] - vals[i + 1] for i in range(len(vals) - 1)]
    for d in drops:
        assert d > 0.0
        assert math.isclose(d, drops[0], rel_tol=1e-12)

# Excessive tension clamps reduced slip resistance cleanly to 0
clamping_lost = bolt_preloaded(bolt_class=88, slip_category=2, applied_tension=500.0)
assert clamping_lost["tension_reduced_slip_resistance"] == 0.0

# Slip resistance scales linearly with friction surfaces and slip factor; normal holes strongest
one_face = bolt_preloaded(friction_surfaces=1, slip_factor=0.25, hole_type=1)
two_faces = bolt_preloaded(friction_surfaces=2, slip_factor=0.5, hole_type=1)
assert math.isclose(two_faces["slip_resistance_uls"], 4.0 * one_face["slip_resistance_uls"], rel_tol=1e-12)
for ht in (2, 3, 4, 5):
    slotted = bolt_preloaded(hole_type=ht)
    assert 0.0 < slotted["slip_resistance_uls"] < p88["slip_resistance_uls"]

# 5. Fillet weld invariants
w4 = fillet_weld(throat_thickness=4.0, effective_length=100.0)
w8 = fillet_weld(throat_thickness=8.0, effective_length=100.0)
w12 = fillet_weld(throat_thickness=12.0, effective_length=100.0)
# Linear scaling with throat thickness a_w
assert math.isclose(w8["resistance_per_unit_length"], 2.0 * w4["resistance_per_unit_length"], rel_tol=1e-12)
assert math.isclose(w12["resistance_per_unit_length"], 3.0 * w4["resistance_per_unit_length"], rel_tol=1e-12)
assert math.isclose(w8["total_resistance"], 2.0 * w4["total_resistance"], rel_tol=1e-12)
assert math.isclose(w12["total_resistance"], 3.0 * w4["total_resistance"], rel_tol=1e-12)

# Linear scaling with effective length
w_long = fillet_weld(throat_thickness=4.0, effective_length=250.0)
assert math.isclose(w_long["total_resistance"], 2.5 * w4["total_resistance"], rel_tol=1e-12)

# Monotonicity in f_u, beta_w, gamma_M2
assert fillet_weld(ultimate_strength=540.0)["resistance_per_unit_length"] > fillet_weld(ultimate_strength=360.0)["resistance_per_unit_length"]
assert fillet_weld(correlation_factor=1.0)["resistance_per_unit_length"] < fillet_weld(correlation_factor=0.8)["resistance_per_unit_length"]
assert fillet_weld(gamma_m2=1.5)["resistance_per_unit_length"] < fillet_weld(gamma_m2=1.25)["resistance_per_unit_length"]

# Directional method symmetry and compression vs tension normal-stress cap
w_pos = fillet_weld(normal_stress_perp=90.0, shear_stress_perp=50.0, shear_stress_parallel=40.0)
w_neg = fillet_weld(normal_stress_perp=-90.0, shear_stress_perp=-50.0, shear_stress_parallel=-40.0)
assert math.isclose(w_pos["equivalent_stress"], w_neg["equivalent_stress"], rel_tol=1e-12)
assert w_pos["directional_normal_utilization"] > 0.0
assert w_neg["directional_normal_utilization"] == 0.0
assert math.isclose(
    w_pos["directional_utilization"],
    max(w_pos["directional_von_mises_utilization"], w_pos["directional_normal_utilization"]),
    rel_tol=1e-12,
)
`;

    const res = spawnSync(python, ['-c', invariantScript], {
      cwd: tempDir,
      encoding: 'utf8',
    });
    expect(res.status, `${res.stdout}\n${res.stderr}`).toBe(0);
  }, 30_000);
});

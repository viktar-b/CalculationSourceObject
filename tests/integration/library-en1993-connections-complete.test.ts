import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  CommandReportSchema,
  parseExecutionResponse,
  prepareExecutionDocument,
  verifyExecution,
} from '@cs-object/core';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { resolvePython } from '../../scripts/resolve-python.ts';

const repoRoot = fileURLToPath(new URL('../..', import.meta.url));
const cli = join(repoRoot, 'packages/cso-cli/dist/cli.js');
const libraryCalcs = join(repoRoot, 'library/calculations');
const python = resolvePython(repoRoot);

const COMPLETE_CONNECTION_MODULES = [
  'shared/en1993/connections/iso_bolt_geometry.cso.py',
  'shared/en1993/connections/bolt_nonpreloaded.cso.py',
  'shared/en1993/connections/bolt_preloaded.cso.py',
  'shared/en1993/connections/block_tearing.cso.py',
  'shared/en1993/connections/fillet_weld.cso.py',
  'shared/en1993/connections/butt_weld.cso.py',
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

function executeCase(relSource: string, inputs: Record<string, number> = {}) {
  const res = spawnSync(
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
      '4',
      '--supported-execution-protocol',
      '5',
    ],
    {
      cwd: tempDir,
      encoding: 'utf8',
      maxBuffer: 32 * 1024 * 1024,
    },
  );
  const parsed = parseExecutionResponse(JSON.parse(res.stdout));
  if (!parsed.success) {
    throw new Error(
      `Invalid execution payload for ${relSource}: ${parsed.error.message}`,
    );
  }
  return { status: res.status, stderr: res.stderr, response: parsed.data };
}

beforeAll(() => {
  tempDir = mkdtempSync(join(tmpdir(), 'cso-en1993-connections-complete-'));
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

describe('EN 1993-1-8 complete connections suite', () => {
  test('bindings check and strict lint pass across all 6 EN 1993-1-8 connection modules', () => {
    const bindingsCheck = runCso(['bindings', workCalcs, '--check']);
    expect(bindingsCheck.status, bindingsCheck.stderr).toBe(0);

    for (const source of COMPLETE_CONNECTION_MODULES) {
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

  test('multi-branch cso verify passes across all new and enhanced connection branches', () => {
    const validCases: {
      label: string;
      source: string;
      inputs?: Record<string, number>;
    }[] = [
      {
        label: 'iso_bolt_geometry M12',
        source: 'shared/en1993/connections/iso_bolt_geometry.cso.py',
        inputs: { bolt_size: 12 },
      },
      {
        label: 'iso_bolt_geometry M24',
        source: 'shared/en1993/connections/iso_bolt_geometry.cso.py',
        inputs: { bolt_size: 24 },
      },
      {
        label: 'iso_bolt_geometry M36',
        source: 'shared/en1993/connections/iso_bolt_geometry.cso.py',
        inputs: { bolt_size: 36 },
      },
      {
        label: 'bolt_nonpreloaded oversized hole + long joint + packing',
        source: 'shared/en1993/connections/bolt_nonpreloaded.cso.py',
        inputs: {
          hole_bearing_type: 2,
          joint_length: 800,
          packing_thickness: 18,
        },
      },
      {
        label: 'bolt_nonpreloaded countersunk depth + slotted perp hole',
        source: 'shared/en1993/connections/bolt_nonpreloaded.cso.py',
        inputs: {
          bolt_head_type: 2,
          hole_bearing_type: 3,
          plate_thickness: 16,
          countersunk_depth: 13,
        },
      },
      {
        label: 'bolt_preloaded Category B/C/E full summary',
        source: 'shared/en1993/connections/bolt_preloaded.cso.py',
        inputs: {
          bolt_class: 109,
          slip_category: 1,
          hole_type: 2,
          hole_bearing_type: 3,
          bolt_head_type: 2,
          plate_thickness: 16,
          countersunk_depth: 13,
          applied_tension: 40,
          applied_tension_uls: 80,
          applied_shear_sls: 35,
          applied_shear_uls: 55,
        },
      },
      {
        label: 'bolt_preloaded Category B valid with F_v,Ed > F_s,Rd',
        source: 'shared/en1993/connections/bolt_preloaded.cso.py',
        inputs: {
          bolt_class: 88,
          slip_category: 1,
          hole_type: 1,
          applied_tension: 0,
          applied_tension_uls: 0,
          applied_shear_sls: 50,
          applied_shear_uls: 75,
        },
      },
      {
        label: 'bolt_preloaded Category B combined ULS shear-tension fail',
        source: 'shared/en1993/connections/bolt_preloaded.cso.py',
        inputs: {
          bolt_class: 88,
          slip_category: 1,
          hole_type: 1,
          applied_shear_sls: 10,
          applied_shear_uls: 80,
          applied_tension: 65,
          applied_tension_uls: 100,
        },
      },
      {
        label: 'block_tearing concentric',
        source: 'shared/en1993/connections/block_tearing.cso.py',
        inputs: { loading_eccentricity: 1, applied_force: 220 },
      },
      {
        label: 'block_tearing eccentric',
        source: 'shared/en1993/connections/block_tearing.cso.py',
        inputs: { loading_eccentricity: 2, applied_force: 360 },
      },
      {
        label: 'fillet_weld long joint Cl. 4.11 active',
        source: 'shared/en1993/connections/fillet_weld.cso.py',
        inputs: {
          throat_thickness: 6,
          effective_length: 2000,
          applied_weld_force: 1800,
          weld_length_for_long_joint: 2000,
        },
      },
      {
        label: 'fillet_weld long lap pure shear directional == simplified',
        source: 'shared/en1993/connections/fillet_weld.cso.py',
        inputs: {
          throat_thickness: 6,
          effective_length: 2700,
          ultimate_strength: 470,
          correlation_factor: 0.9,
          gamma_m2: 1.25,
          applied_weld_force: 3000,
          normal_stress_perp: 0,
          shear_stress_perp: 0,
          shear_stress_parallel: 185.1851851851852,
          weld_length_for_long_joint: 2700,
        },
      },
      {
        label: 'butt_weld full penetration Cl. 4.7.1',
        source: 'shared/en1993/connections/butt_weld.cso.py',
        inputs: { butt_weld_type: 1 },
      },
      {
        label: 'butt_weld partial penetration Cl. 4.7.2',
        source: 'shared/en1993/connections/butt_weld.cso.py',
        inputs: { butt_weld_type: 2, effective_throat: 8 },
      },
      {
        label: 'butt_weld T-butt qualifying Cl. 4.7.3(1)',
        source: 'shared/en1993/connections/butt_weld.cso.py',
        inputs: {
          butt_weld_type: 3,
          connected_thickness: 12,
          effective_throat: 14,
          unwelded_root_gap: 2,
        },
      },
      {
        label: 'butt_weld T-butt non-qualifying Cl. 4.7.3(2)',
        source: 'shared/en1993/connections/butt_weld.cso.py',
        inputs: {
          butt_weld_type: 3,
          connected_thickness: 12,
          effective_throat: 10,
          unwelded_root_gap: 3,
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

  test('cross-module ISO bolt geometry composition and non-duplicative physics invariants hold', () => {
    const invariantScript = `
import math
import sys

sys.path.insert(0, ${JSON.stringify(workCalcs)})

from _cso_bindings.shared.en1993.connections.iso_bolt_geometry import calculate as iso_bolt_geometry
from _cso_bindings.shared.en1993.connections.bolt_nonpreloaded import calculate as bolt_nonpreloaded
from _cso_bindings.shared.en1993.connections.bolt_preloaded import calculate as bolt_preloaded
from _cso_bindings.shared.en1993.connections.block_tearing import calculate as block_tearing
from _cso_bindings.shared.en1993.connections.fillet_weld import calculate as fillet_weld
from _cso_bindings.shared.en1993.connections.butt_weld import calculate as butt_weld

# 1. Every ISO bolt size M12..M36 feeds cleanly into non-preloaded and preloaded bolt modules
prev_fv = 0.0
prev_ft = 0.0
prev_fp = 0.0
for size in (12, 16, 20, 22, 24, 27, 30, 36):
    g = iso_bolt_geometry(bolt_size=size)
    assert g["bolt_diameter"] == float(size)
    assert 0.0 < g["tensile_stress_area"] < g["gross_shank_area"]
    assert g["bolt_diameter"] < g["hole_diameter"] < g["oversized_hole_diameter"]
    assert g["hex_across_flats"] < g["mean_head_diameter"] < g["hex_across_points"]
    assert g["countersunk_head_depth"] > 0.0

    # Feed ISO preset into non-preloaded hex and countersunk bolts on 25 mm plate
    np_hex = bolt_nonpreloaded(
        bolt_class=88,
        bolt_head_type=1,
        bolt_diameter=g["bolt_diameter"],
        tensile_stress_area=g["tensile_stress_area"],
        hole_diameter=g["hole_diameter"],
        mean_head_diameter=g["mean_head_diameter"],
        plate_thickness=25.0,
        end_distance=g["min_end_distance"],
        edge_distance=g["min_edge_distance"],
        spacing_parallel=g["min_spacing_parallel"],
        spacing_perpendicular=g["min_spacing_perpendicular"],
    )
    np_csk = bolt_nonpreloaded(
        bolt_class=88,
        bolt_head_type=2,
        bolt_diameter=g["bolt_diameter"],
        tensile_stress_area=g["tensile_stress_area"],
        hole_diameter=g["hole_diameter"],
        mean_head_diameter=g["mean_head_diameter"],
        plate_thickness=25.0,
        countersunk_depth=g["countersunk_head_depth"],
        end_distance=g["min_end_distance"],
        edge_distance=g["min_edge_distance"],
        spacing_parallel=g["min_spacing_parallel"],
        spacing_perpendicular=g["min_spacing_perpendicular"],
    )
    assert 0.0 < np_csk["bearing_resistance"] < np_hex["bearing_resistance"]
    assert np_hex["shear_resistance"] > prev_fv
    assert np_hex["tension_resistance"] > prev_ft
    prev_fv = np_hex["shear_resistance"]
    prev_ft = np_hex["tension_resistance"]

    # Feed ISO preset into preloaded HSFG bolt
    pre = bolt_preloaded(
        bolt_class=109,
        tensile_stress_area=g["tensile_stress_area"],
        bolt_diameter=g["bolt_diameter"],
        hole_diameter=g["hole_diameter"],
        mean_head_diameter=g["mean_head_diameter"],
        plate_thickness=25.0,
        end_distance=g["min_end_distance"],
        edge_distance=g["min_edge_distance"],
        spacing_parallel=g["min_spacing_parallel"],
        spacing_perpendicular=g["min_spacing_perpendicular"],
    )
    assert pre["preload_force"] > prev_fp
    assert pre["tension_resistance"] > 0.0
    assert pre["bearing_resistance"] > 0.0
    assert pre["punching_shear_resistance"] > 0.0
    prev_fp = pre["preload_force"]

# 2. Non-preloaded bolt bearing hole factors, countersunk scaling, long-joint and packing reductions
b_std = bolt_nonpreloaded(hole_bearing_type=1)
b_ov = bolt_nonpreloaded(hole_bearing_type=2)
b_sl = bolt_nonpreloaded(hole_bearing_type=3)
assert math.isclose(b_ov["bearing_resistance"], 0.8 * b_std["bearing_resistance"], rel_tol=1e-12)
assert math.isclose(b_sl["bearing_resistance"], 0.6 * b_std["bearing_resistance"], rel_tol=1e-12)

b_csk_0 = bolt_nonpreloaded(bolt_head_type=2, plate_thickness=12.0, countersunk_depth=0.0)
b_csk_8 = bolt_nonpreloaded(bolt_head_type=2, plate_thickness=12.0, countersunk_depth=8.0)
assert math.isclose(b_csk_8["bearing_resistance"], (8.0 / 12.0) * b_csk_0["bearing_resistance"], rel_tol=1e-12)

lj_0 = bolt_nonpreloaded(bolt_diameter=20.0, joint_length=0.0)
lj_15 = bolt_nonpreloaded(bolt_diameter=20.0, joint_length=300.0)
lj_40 = bolt_nonpreloaded(bolt_diameter=20.0, joint_length=800.0)
lj_65 = bolt_nonpreloaded(bolt_diameter=20.0, joint_length=1300.0)
lj_90 = bolt_nonpreloaded(bolt_diameter=20.0, joint_length=1800.0)
assert math.isclose(lj_0["reduced_shear_resistance"], lj_15["reduced_shear_resistance"], rel_tol=1e-12)
assert lj_65["reduced_shear_resistance"] < lj_40["reduced_shear_resistance"] < lj_15["reduced_shear_resistance"]
assert math.isclose(lj_65["reduced_shear_resistance"], 0.75 * lj_0["shear_resistance"], rel_tol=1e-12)
assert math.isclose(lj_90["reduced_shear_resistance"], lj_65["reduced_shear_resistance"], rel_tol=1e-12)

pk_0 = bolt_nonpreloaded(bolt_diameter=20.0, packing_thickness=0.0)
pk_lim = bolt_nonpreloaded(bolt_diameter=20.0, packing_thickness=20.0 / 3.0)
pk_20 = bolt_nonpreloaded(bolt_diameter=20.0, packing_thickness=20.0)
assert math.isclose(pk_0["packing_factor"], 1.0, rel_tol=1e-12)
assert math.isclose(pk_lim["packing_factor"], 1.0, rel_tol=1e-12)
assert 0.0 < pk_20["packing_factor"] < 1.0
assert math.isclose(pk_20["reduced_shear_resistance"], pk_20["packing_factor"] * pk_20["shear_resistance"], rel_tol=1e-12)

# 3. Preloaded HSFG Cat B/C/E invariants
pre_base = bolt_preloaded(applied_tension=50.0, applied_shear_sls=30.0, applied_shear_uls=30.0)
assert pre_base["slip_utilization_sls"] < pre_base["slip_utilization_uls"]
assert math.isclose(
    pre_base["category_e_tension_utilization"],
    max(50.0 / pre_base["tension_resistance"], 50.0 / pre_base["punching_shear_resistance"]),
    rel_tol=1e-12,
)
pre_lost = bolt_preloaded(applied_tension=300.0, applied_shear_uls=20.0)
assert pre_lost["tension_reduced_slip_resistance"] == 0.0
assert math.isfinite(pre_lost["tension_reduced_slip_utilization"])
assert pre_lost["tension_reduced_slip_utilization"] > 1.0

# 3a. Separate SLS vs ULS tension on Category B
cat_b_sls_only = bolt_preloaded(
    bolt_class=88,
    slip_category=1,
    applied_tension=20.0,
    applied_tension_uls=0.0,
    applied_shear_sls=30.0,
    applied_shear_uls=50.0,
)
cat_b_sep = bolt_preloaded(
    bolt_class=88,
    slip_category=1,
    applied_tension=20.0,
    applied_tension_uls=60.0,
    applied_shear_sls=30.0,
    applied_shear_uls=50.0,
)
assert math.isclose(
    cat_b_sep["tension_reduced_slip_resistance"],
    cat_b_sls_only["tension_reduced_slip_resistance"],
    rel_tol=1e-12,
)
assert math.isclose(cat_b_sep["active_slip_tension"], 20.0, rel_tol=1e-12)
assert math.isclose(cat_b_sep["governing_tension_uls"], 60.0, rel_tol=1e-12)
assert cat_b_sep["category_e_tension_utilization"] > cat_b_sls_only["category_e_tension_utilization"]
assert cat_b_sep["combined_shear_tension_ratio"] > cat_b_sls_only["combined_shear_tension_ratio"]

# 3b. Preloaded countersunk bearing depth reduction (Table 3.4 note 2)
pre_hex = bolt_preloaded(
    bolt_class=109,
    bolt_head_type=1,
    plate_thickness=16.0,
    countersunk_depth=13.0,
)
pre_csk = bolt_preloaded(
    bolt_class=109,
    bolt_head_type=2,
    plate_thickness=16.0,
    countersunk_depth=13.0,
)
assert math.isclose(pre_hex["effective_bearing_thickness"], 16.0, rel_tol=1e-12)
assert math.isclose(pre_csk["effective_bearing_thickness"], 9.5, rel_tol=1e-12)
assert math.isclose(
    pre_csk["bearing_resistance"],
    (9.5 / 16.0) * pre_hex["bearing_resistance"],
    rel_tol=1e-12,
)

# 3c. Preloaded oversized (0.8) vs short-slotted perpendicular (0.6) bearing factor (Cl. 3.6.1(4))
pre_norm = bolt_preloaded(bolt_class=88, hole_type=1, hole_bearing_type=1)
pre_ov = bolt_preloaded(bolt_class=88, hole_type=2, hole_bearing_type=2)
pre_ssp = bolt_preloaded(bolt_class=88, hole_type=2, hole_bearing_type=3)
pre_lsp = bolt_preloaded(bolt_class=88, hole_type=3, hole_bearing_type=1)
assert math.isclose(pre_ov["hole_factor"], 0.85, rel_tol=1e-12)
assert math.isclose(pre_ssp["hole_factor"], 0.85, rel_tol=1e-12)
assert math.isclose(pre_lsp["hole_factor"], 0.70, rel_tol=1e-12)
assert math.isclose(pre_ov["bearing_resistance"], 0.8 * pre_norm["bearing_resistance"], rel_tol=1e-12)
assert math.isclose(pre_ssp["bearing_resistance"], 0.6 * pre_norm["bearing_resistance"], rel_tol=1e-12)
assert math.isclose(pre_ssp["bearing_resistance"], pre_lsp["bearing_resistance"], rel_tol=1e-12)

# 3d. Preloaded ULS combined shear-tension interaction (Table 3.2 / Table 3.4)
pre_comb = bolt_preloaded(
    bolt_class=88,
    slip_category=1,
    applied_shear_sls=10.0,
    applied_shear_uls=80.0,
    applied_tension=65.0,
    applied_tension_uls=100.0,
)
assert pre_comb["shear_utilization"] < 1.0
assert pre_comb["category_e_tension_utilization"] < 1.0
assert math.isclose(
    pre_comb["combined_shear_tension_ratio"],
    80.0 / pre_comb["shear_resistance"] + 100.0 / (1.4 * pre_comb["tension_resistance"]),
    rel_tol=1e-12,
)
assert pre_comb["combined_shear_tension_ratio"] > 1.35

# 4. Block tearing invariants
bt1 = block_tearing(loading_eccentricity=1, net_tension_area=400.0, net_shear_area=1200.0)
bt2 = block_tearing(loading_eccentricity=2, net_tension_area=400.0, net_shear_area=1200.0)
bt1_2x = block_tearing(loading_eccentricity=1, net_tension_area=800.0, net_shear_area=2400.0)
assert bt1["governing_resistance"] > bt2["governing_resistance"] > 0.0
assert math.isclose(bt1_2x["governing_resistance"], 2.0 * bt1["governing_resistance"], rel_tol=1e-12)
assert math.isclose(
    bt1["concentric_resistance"] - bt2["eccentric_resistance"],
    0.5 * bt1["tension_fracture_component"],
    rel_tol=1e-12,
)

# 5. Fillet weld Cl. 4.11 long-weld & leg length invariants
fw_0 = fillet_weld(throat_thickness=6.0, effective_length=100.0, weld_length_for_long_joint=0.0)
fw_150 = fillet_weld(throat_thickness=6.0, effective_length=100.0, weld_length_for_long_joint=900.0)
fw_300 = fillet_weld(throat_thickness=6.0, effective_length=100.0, weld_length_for_long_joint=1800.0)
fw_450 = fillet_weld(throat_thickness=6.0, effective_length=100.0, weld_length_for_long_joint=2700.0)
fw_600 = fillet_weld(throat_thickness=6.0, effective_length=100.0, weld_length_for_long_joint=3600.0)
assert math.isclose(fw_0["leg_length"], 6.0 * math.sqrt(2.0), rel_tol=1e-12)
assert math.isclose(fw_0["reduced_total_resistance"], fw_150["reduced_total_resistance"], rel_tol=1e-12)
assert math.isclose(fw_0["directional_stress_limit"], fw_150["directional_stress_limit"], rel_tol=1e-12)
assert math.isclose(fw_0["normal_stress_limit"], fw_150["normal_stress_limit"], rel_tol=1e-12)
assert fw_450["reduced_total_resistance"] < fw_300["reduced_total_resistance"] < fw_150["reduced_total_resistance"]
assert math.isclose(fw_450["reduced_total_resistance"], 0.6 * fw_0["total_resistance"], rel_tol=1e-12)
assert math.isclose(fw_450["directional_stress_limit"], 0.6 * fw_0["directional_stress_limit"], rel_tol=1e-12)
assert math.isclose(fw_450["normal_stress_limit"], 0.6 * fw_0["normal_stress_limit"], rel_tol=1e-12)
assert math.isclose(fw_600["reduced_total_resistance"], fw_450["reduced_total_resistance"], rel_tol=1e-12)

# Long lap weld pure longitudinal shear agrees identically between simplified and directional methods
tau_long = 3000.0 * 1000.0 / (6.0 * 2700.0)
fw_lap = fillet_weld(
    throat_thickness=6.0,
    effective_length=2700.0,
    ultimate_strength=470.0,
    correlation_factor=0.9,
    gamma_m2=1.25,
    applied_weld_force=3000.0,
    normal_stress_perp=0.0,
    shear_stress_perp=0.0,
    shear_stress_parallel=tau_long,
    weld_length_for_long_joint=2700.0,
)
assert math.isclose(fw_lap["long_weld_factor"], 0.6, rel_tol=1e-12)
assert fw_lap["simplified_utilization"] > 1.2
assert math.isclose(fw_lap["directional_utilization"], fw_lap["simplified_utilization"], rel_tol=1e-12)

# Hex head non-preloaded bolt accepts countersunk_depth > plate_thickness without error
np_hex_deep = bolt_nonpreloaded(bolt_head_type=1, plate_thickness=10.0, countersunk_depth=13.0)
assert math.isclose(np_hex_deep["effective_bearing_thickness"], 10.0, rel_tol=1e-12)

# 6. Butt weld Cl. 4.7.1, 4.7.2, 4.7.3 invariants
bw_fp = butt_weld(butt_weld_type=1, connected_thickness=12.0, effective_throat=12.0, unwelded_root_gap=2.0)
bw_tb_ok = butt_weld(butt_weld_type=3, connected_thickness=12.0, effective_throat=12.0, unwelded_root_gap=2.4)
bw_tb_gap = butt_weld(butt_weld_type=3, connected_thickness=12.0, effective_throat=12.0, unwelded_root_gap=2.5)
bw_pp = butt_weld(butt_weld_type=2, connected_thickness=12.0, effective_throat=12.0, unwelded_root_gap=2.5)
assert bw_fp["qualifies_as_full_penetration"] == 1
assert bw_tb_ok["qualifies_as_full_penetration"] == 1
assert bw_tb_gap["qualifies_as_full_penetration"] == 0
assert bw_pp["qualifies_as_full_penetration"] == 0
assert math.isclose(bw_tb_ok["design_axial_resistance"], bw_fp["design_axial_resistance"], rel_tol=1e-12)
assert math.isclose(bw_tb_gap["design_axial_resistance"], bw_pp["design_axial_resistance"], rel_tol=1e-12)
assert math.isclose(bw_fp["full_pen_axial_resistance"], math.sqrt(3.0) * bw_fp["full_pen_shear_resistance"], rel_tol=1e-12)
`;

    const res = spawnSync(python, ['-c', invariantScript], {
      cwd: tempDir,
      encoding: 'utf8',
    });
    expect(res.status, `${res.stdout}\n${res.stderr}`).toBe(0);
  }, 30_000);

  test('engineering check, applicability, and guard regressions cover all 6 cross-check fixes', () => {
    // 1. Valid Category B joint with F_v,Ed > F_s,Rd passes all checks; ULS slip is Not applicable
    const catB = executeCase(
      'shared/en1993/connections/bolt_preloaded.cso.py',
      {
        bolt_class: 88,
        slip_category: 1,
        hole_type: 1,
        applied_tension: 0,
        applied_tension_uls: 0,
        applied_shear_sls: 50,
        applied_shear_uls: 75,
      },
    );
    expect(catB.status, catB.stderr).toBe(0);
    expect(catB.response.ok).toBe(true);
    if (!catB.response.ok) return;
    const catBVerified = verifyExecution({
      execution: catB.response.execution,
    });
    expect(catBVerified.ok).toBe(true);
    const catBChecks = Object.fromEntries(
      (catB.response.execution.checkOutcomes ?? []).map((item) => [
        item.checkId,
        item.value,
      ]),
    );
    const catBApps = Object.fromEntries(
      (catB.response.execution.applicabilityOutcomes ?? []).map((item) => [
        item.applicabilityId,
        item.value,
      ]),
    );
    expect(catBApps['category-b-sls-slip-applicable']).toBe(true);
    expect(catBApps['category-c-uls-slip-applicable']).toBe(false);
    expect(catBChecks['governing-slip-utilization']).toBe(true);
    expect(catBChecks['tension-reduced-slip-utilization']).toBe(true);
    expect(catBChecks['category-e-tension-utilization']).toBe(true);
    expect(catBChecks['uls-bolt-shear-utilization']).toBe(true);
    expect(catBChecks['uls-plate-bearing-utilization']).toBe(true);
    expect(catBChecks['combined-shear-tension-uls']).toBe(true);

    const catBDoc = prepareExecutionDocument({
      execution: catB.response.execution,
      assets: [],
    });
    const checksSection = catBDoc.sections.find(
      (sec) =>
        sec.title ===
        'Category B, Category C, and Category E utilization checks (Table 3.2)',
    );
    expect(checksSection).toBeDefined();
    const ulsSlipNote = checksSection?.applicabilityNotes?.find(
      (item) => item.id === 'category-c-uls-slip-applicable',
    );
    expect(ulsSlipNote?.value).toBe(false);
    const slsSlipNote = checksSection?.applicabilityNotes?.find(
      (item) => item.id === 'category-b-sls-slip-applicable',
    );
    expect(slsSlipNote?.value).toBe(true);
    const govSlipCheck = checksSection?.engineeringChecks?.find(
      (item) => item.id === 'governing-slip-utilization',
    );
    expect(govSlipCheck?.value).toBe(true);
    expect(govSlipCheck?.reasons).toBeUndefined();
    const ulsSlipSymbolId = catB.response.execution.authoring?.outputs.find(
      (item) => item.name === 'slip_utilization_uls',
    )?.symbolId;
    const govSlipSymbolId = catB.response.execution.authoring?.outputs.find(
      (item) => item.name === 'governing_slip_utilization',
    )?.symbolId;
    expect(ulsSlipSymbolId).toBeDefined();
    expect(govSlipSymbolId).toBeDefined();
    const ulsSlipItem = checksSection?.items.find(
      (item) =>
        (item.kind === 'symbol' && item.symbol.id === ulsSlipSymbolId) ||
        (item.kind === 'symbolRef' && item.id === ulsSlipSymbolId),
    );
    expect(ulsSlipItem).toBeDefined();
    if (ulsSlipItem?.kind === 'symbol' || ulsSlipItem?.kind === 'symbolRef') {
      expect(ulsSlipItem.applicability?.state).toBe('not-applicable');
    }
    const govSlipItem = checksSection?.items.find(
      (item) =>
        (item.kind === 'symbol' && item.symbol.id === govSlipSymbolId) ||
        (item.kind === 'symbolRef' && item.id === govSlipSymbolId),
    );
    expect(govSlipItem).toBeDefined();
    if (govSlipItem?.kind === 'symbol' || govSlipItem?.kind === 'symbolRef') {
      expect(govSlipItem.applicability).toBeUndefined();
    }

    // 2. Preloaded ULS combined shear + tension interaction fails at ~1.356 while individual checks pass
    const catBComb = executeCase(
      'shared/en1993/connections/bolt_preloaded.cso.py',
      {
        bolt_class: 88,
        slip_category: 1,
        hole_type: 1,
        applied_shear_sls: 10,
        applied_shear_uls: 80,
        applied_tension: 65,
        applied_tension_uls: 100,
      },
    );
    expect(catBComb.status, catBComb.stderr).toBe(0);
    expect(catBComb.response.ok).toBe(true);
    if (!catBComb.response.ok) return;
    const combChecks = Object.fromEntries(
      (catBComb.response.execution.checkOutcomes ?? []).map((item) => [
        item.checkId,
        item.value,
      ]),
    );
    expect(combChecks['uls-bolt-shear-utilization']).toBe(true);
    expect(combChecks['category-e-tension-utilization']).toBe(true);
    expect(combChecks['combined-shear-tension-uls']).toBe(false);
    const combRatio = catBComb.response.execution.authoring?.outputs.find(
      (item) => item.name === 'combined_shear_tension_ratio',
    )?.value;
    expect(combRatio).toBeCloseTo(1.356495, 4);

    // 3. Long lap weld directional and simplified methods both fail identically under Cl. 4.11
    const longWeld = executeCase(
      'shared/en1993/connections/fillet_weld.cso.py',
      {
        throat_thickness: 6,
        effective_length: 2700,
        ultimate_strength: 470,
        correlation_factor: 0.9,
        gamma_m2: 1.25,
        applied_weld_force: 3000,
        normal_stress_perp: 0,
        shear_stress_perp: 0,
        shear_stress_parallel: (3000 * 1000) / (6 * 2700),
        weld_length_for_long_joint: 2700,
      },
    );
    expect(longWeld.status, longWeld.stderr).toBe(0);
    expect(longWeld.response.ok).toBe(true);
    if (!longWeld.response.ok) return;
    const weldChecks = Object.fromEntries(
      (longWeld.response.execution.checkOutcomes ?? []).map((item) => [
        item.checkId,
        item.value,
      ]),
    );
    expect(weldChecks['fillet-weld-simplified-utilization']).toBe(false);
    expect(weldChecks['fillet-weld-directional-vm']).toBe(false);
    expect(weldChecks['fillet-weld-directional-governing']).toBe(false);

    // 4. Countersunk depth c_cs > t_p rejected for both preloaded and non-preloaded countersunk bolts
    const npReject = verifyCase(
      'shared/en1993/connections/bolt_nonpreloaded.cso.py',
      {
        bolt_head_type: 2,
        plate_thickness: 10,
        countersunk_depth: 13,
      },
    );
    expect(npReject.status).not.toBe(0);
    expect(npReject.parsed.ok).toBe(false);

    const preReject = verifyCase(
      'shared/en1993/connections/bolt_preloaded.cso.py',
      {
        bolt_head_type: 2,
        plate_thickness: 12,
        countersunk_depth: 13,
      },
    );
    expect(preReject.status).not.toBe(0);
    expect(preReject.parsed.ok).toBe(false);
  }, 60_000);
});

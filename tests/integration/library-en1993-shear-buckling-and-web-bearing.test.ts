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

const TARGET_MODULES = [
  'shared/en1993/resistance/shear_buckling.cso.py',
  'shared/en1993/resistance/hollow_web_bearing.cso.py',
  'steel/en1993/hot_rolled_i/shear_web.cso.py',
  'steel/en1993/welded_i/shear_web.cso.py',
  'steel/en1993/pfc/shear_web.cso.py',
  'steel/en1993/shs/shear_web.cso.py',
  'steel/en1993/rhs/shear_web.cso.py',
  'steel/en1993/tee_split_from_i/shear_web.cso.py',
  'steel/en1993/ehs/shear.cso.py',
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
  return {
    checks,
    applicability,
    rootOutputs,
  };
}

beforeAll(() => {
  tempDir = mkdtempSync(join(tmpdir(), 'cso-en1993-shear-buckling-'));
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

describe('EN 1993-1-5 shear buckling, hollow web bearing, and Split Tee / EHS shear', () => {
  test('bindings check, strict lint, and html --check-layout pass across all 9 modules', () => {
    const bindingsCheck = runCso(['bindings', workCalcs, '--check']);
    expect(bindingsCheck.status, bindingsCheck.stderr).toBe(0);

    for (const relSource of TARGET_MODULES) {
      const sourcePath = join(workCalcs, relSource);
      const lint = runCso([
        'lint',
        sourcePath,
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
      expect(payload.ok, relSource).toBe(true);
      expect(payload.counts.error, relSource).toBe(0);
      expect(payload.counts.warning, relSource).toBe(0);

      const outHtml = join(
        tempDir,
        `${relSource.replaceAll('/', '_').replace('.cso.py', '.html')}`,
      );
      const html = runCso([
        'html',
        sourcePath,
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
      expect(html.status, `${relSource}: ${html.stdout}\n${html.stderr}`).toBe(
        0,
      );
      const report = CommandReportSchema.parse(JSON.parse(html.stdout));
      expect(report.ok, relSource).toBe(true);
      expect(report.checks.rendering.status, relSource).toBe('passed');
    }
  }, 180_000);

  test('multi-branch cso verify passes across end-post types, bearing positions, Split Tee, and EHS regimes', () => {
    const cases: {
      label: string;
      source: string;
      inputs?: Record<string, number>;
    }[] = [
      {
        label: 'shear_buckling rigid short panel (a/h_w < 1)',
        source: 'shared/en1993/resistance/shear_buckling.cso.py',
        inputs: { stiffener_spacing: 750, end_post_type: 1 },
      },
      {
        label: 'shear_buckling rigid long panel (a/h_w >= 1, lambda_w >= 1.08)',
        source: 'shared/en1993/resistance/shear_buckling.cso.py',
        inputs: { stiffener_spacing: 1500, end_post_type: 1 },
      },
      {
        label: 'shear_buckling non-rigid end post',
        source: 'shared/en1993/resistance/shear_buckling.cso.py',
        inputs: { stiffener_spacing: 1500, end_post_type: 2 },
      },
      {
        label: 'shear_buckling unstiffened web',
        source: 'shared/en1993/resistance/shear_buckling.cso.py',
        inputs: { stiffener_spacing: 1500, end_post_type: 3 },
      },
      {
        label: 'shear_buckling M_Ed >= M_f,Rd zero flange contribution',
        source: 'shared/en1993/resistance/shear_buckling.cso.py',
        inputs: { applied_moment: 5000, end_post_type: 1 },
      },
      {
        label: 'shear_buckling one-sided flange cap with gamma_m0 != gamma_m1',
        source: 'shared/en1993/resistance/shear_buckling.cso.py',
        inputs: {
          flange_width: 400,
          flange_thickness: 12,
          flange_overhang_sides: 1,
          gamma_m0: 1.0,
          gamma_m1: 1.1,
        },
      },
      {
        label: 'hollow_web_bearing interior',
        source: 'shared/en1993/resistance/hollow_web_bearing.cso.py',
        inputs: { load_position: 1, stiff_bearing_length: 100 },
      },
      {
        label: 'hollow_web_bearing end support',
        source: 'shared/en1993/resistance/hollow_web_bearing.cso.py',
        inputs: { load_position: 2, stiff_bearing_length: 100 },
      },
      {
        label: 'welded_i slender rigid plate girder',
        source: 'steel/en1993/welded_i/shear_web.cso.py',
        inputs: {
          section_depth: 1000,
          section_width: 300,
          web_thickness: 8,
          flange_thickness: 20,
          weld_throat: 6,
          end_post_type: 1,
          stiffener_spacing: 1200,
          applied_moment: 400,
        },
      },
      {
        label: 'hot_rolled_i stocky exempt 457x191x82 UB at V_Ed = 950 kN',
        source: 'steel/en1993/hot_rolled_i/shear_web.cso.py',
        inputs: {
          section_depth: 460,
          section_width: 191.3,
          web_thickness: 9.9,
          flange_thickness: 16,
          root_radius: 10.2,
          end_post_type: 3,
          applied_shear: 950,
        },
      },
      {
        label: 'hot_rolled_i slender unstiffened web',
        source: 'steel/en1993/hot_rolled_i/shear_web.cso.py',
        inputs: {
          section_depth: 900,
          section_width: 300,
          web_thickness: 10,
          flange_thickness: 20,
          root_radius: 18,
          end_post_type: 3,
        },
      },
      {
        label: 'pfc slender stiffened web',
        source: 'steel/en1993/pfc/shear_web.cso.py',
        inputs: {
          section_depth: 500,
          section_width: 120,
          web_thickness: 6,
          flange_thickness: 14,
          root_radius: 10,
          end_post_type: 2,
          stiffener_spacing: 900,
        },
      },
      {
        label: 'shs end support cold-formed',
        source: 'steel/en1993/shs/shear_web.cso.py',
        inputs: {
          manufacturing_process: 2,
          load_position: 2,
          stiff_bearing_length: 80,
          applied_transverse_force: 220,
        },
      },
      {
        label: 'rhs end support cold-formed',
        source: 'steel/en1993/rhs/shear_web.cso.py',
        inputs: {
          manufacturing_process: 2,
          load_position: 2,
          stiff_bearing_length: 80,
          applied_transverse_force: 220,
        },
      },
      {
        label: 'tee_split_from_i stocky UC stem interior bearing',
        source: 'steel/en1993/tee_split_from_i/shear_web.cso.py',
        inputs: { bearing_position: 1, applied_shear: 150 },
      },
      {
        label: 'tee_split_from_i slender UB stem end bearing',
        source: 'steel/en1993/tee_split_from_i/shear_web.cso.py',
        inputs: {
          section_breadth: 191.3,
          section_depth: 230,
          web_thickness: 9.9,
          flange_thickness: 16,
          root_radius: 10.2,
          bearing_position: 2,
          end_distance: 15,
          applied_shear: 250,
        },
      },
      {
        label: 'ehs hot-finished EN 10210',
        source: 'steel/en1993/ehs/shear.cso.py',
        inputs: {
          manufacturing_process: 1,
          applied_shear_z: 250,
          applied_shear_y: 150,
        },
      },
      {
        label: 'ehs cold-formed EN 10219 high shear',
        source: 'steel/en1993/ehs/shear.cso.py',
        inputs: {
          manufacturing_process: 2,
          delivery_condition: 3,
          steel_grade: 420,
          applied_shear_z: 800,
          applied_shear_y: 400,
        },
      },
    ];

    for (const tc of cases) {
      const outcome = verifyCase(tc.source, tc.inputs);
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

  test('stocky exempt rolled beam passes with zero failing check badges and Split Tee flags slender outstand stems', () => {
    const ub457Inputs = {
      section_depth: 460,
      section_width: 191.3,
      web_thickness: 9.9,
      flange_thickness: 16,
      root_radius: 10.2,
      steel_grade: 355,
      en10025_part: 2,
      national_annex: 1,
      end_post_type: 3,
      applied_shear: 950,
    };

    const ubOutcomes = executeAndDeriveOutcomes(
      'steel/en1993/hot_rolled_i/shear_web.cso.py',
      ub457Inputs,
    );
    expect(ubOutcomes.rootOutputs.plastic_shear_resistance).toBeCloseTo(
      986.12,
      1,
    );
    expect(ubOutcomes.rootOutputs.governing_shear_resistance).toBeCloseTo(
      ubOutcomes.rootOutputs.plastic_shear_resistance,
      6,
    );
    expect(ubOutcomes.rootOutputs.governing_shear_utilization).toBeCloseTo(
      950 / ubOutcomes.rootOutputs.plastic_shear_resistance,
      6,
    );
    expect(ubOutcomes.applicability['shear-buckling-required']).toBe(
      'not-applicable',
    );
    expect(ubOutcomes.checks['governing-shear-utilization']).toBe('pass');
    expect(Object.values(ubOutcomes.checks)).not.toContain('fail');

    const ubHtmlPath = join(tempDir, 'ub457_950kN.html');
    const ubHtmlRes = runCso([
      'html',
      join(workCalcs, 'steel/en1993/hot_rolled_i/shear_web.cso.py'),
      '--function',
      'calculate',
      '--project-root',
      workCalcs,
      ...Object.entries(ub457Inputs).flatMap(([k, v]) => [
        '--input',
        `${k}=${v}`,
      ]),
      '--out',
      ubHtmlPath,
      '--no-evidence',
      '--format',
      'json',
    ]);
    expect(ubHtmlRes.status, ubHtmlRes.stderr).toBe(0);
    const ubHtml = readFileSync(ubHtmlPath, 'utf8');
    expect(ubHtml).toContain('data-check="governing-shear-utilization"');
    expect(ubHtml).toContain('data-check-result="pass"');
    expect(ubHtml).not.toContain('data-check-result="fail"');

    // Stocky UC split tee: both shear and single-flange local bearing checks are applicable and pass
    const stockyTee = executeAndDeriveOutcomes(
      'steel/en1993/tee_split_from_i/shear_web.cso.py',
    );
    expect(
      stockyTee.applicability['stem-outstand-compression-slenderness'],
    ).toBe('applicable');
    expect(stockyTee.checks['shear-utilization']).toBe('pass');
    expect(stockyTee.checks['stem-bearing-utilization']).toBe('pass');

    // Slender UB split tee (457x191x82 half): shear passes (V_pl,Rd = 399.04 kN), while local stem bearing is flagged Not applicable
    const slenderTee = executeAndDeriveOutcomes(
      'steel/en1993/tee_split_from_i/shear_web.cso.py',
      {
        section_breadth: 191.3,
        section_depth: 230,
        web_thickness: 9.9,
        flange_thickness: 16,
        root_radius: 10.2,
        applied_shear: 200,
        bearing_position: 1,
        stiff_bearing_length: 100,
        applied_transverse_force: 200,
      },
    );
    expect(slenderTee.rootOutputs.plastic_shear_resistance).toBeCloseTo(
      399.04,
      1,
    );
    expect(
      slenderTee.applicability['stem-outstand-compression-slenderness'],
    ).toBe('not-applicable');
    expect(slenderTee.checks['shear-utilization']).toBe('pass');
    expect(slenderTee.checks['stem-bearing-utilization']).toBe(
      'not-applicable',
    );
  }, 120_000);

  test('non-duplicative physics invariants and EN 1993-1-5 / EN 1993-1-8 benchmarks hold across all modules', () => {
    const invariantScript = `
import math
import sys

sys.path.insert(0, ${JSON.stringify(workCalcs)})

from _cso_bindings.shared.en1993.resistance.shear_buckling import calculate as shear_buckling
from _cso_bindings.shared.en1993.resistance.hollow_web_bearing import calculate as hollow_web_bearing
from _cso_bindings.steel.en1993.welded_i.shear_web import calculate as welded_i_shear_web
from _cso_bindings.steel.en1993.pfc.shear_web import calculate as pfc_shear_web
from _cso_bindings.steel.en1993.shs.shear_web import calculate as shs_shear_web
from _cso_bindings.steel.en1993.rhs.shear_web import calculate as rhs_shear_web
from _cso_bindings.steel.en1993.tee_split_from_i.shear_web import calculate as tee_shear_web
from _cso_bindings.steel.en1993.chs.shear_web import calculate as chs_shear
from _cso_bindings.steel.en1993.ehs.shear import calculate as ehs_shear

# 1. Shear buckling monotonicity in a_st, end-post hierarchy, moment reduction, gamma_m0 M_f,Rd, and one-sided PFC cap
prev_k_tau = math.inf
prev_v_b = math.inf
for a_st in (600.0, 900.0, 1000.0, 1500.0, 2500.0, 4000.0):
    out = shear_buckling(web_depth=1000.0, web_thickness=10.0, stiffener_spacing=a_st, end_post_type=1)
    assert out["shear_buckling_coefficient"] < prev_k_tau
    assert out["shear_buckling_resistance"] < prev_v_b
    prev_k_tau = out["shear_buckling_coefficient"]
    prev_v_b = out["shear_buckling_resistance"]

rigid = shear_buckling(web_depth=1000.0, web_thickness=10.0, stiffener_spacing=1500.0, end_post_type=1)
nonrigid = shear_buckling(web_depth=1000.0, web_thickness=10.0, stiffener_spacing=1500.0, end_post_type=2)
unstiff = shear_buckling(web_depth=1000.0, web_thickness=10.0, stiffener_spacing=1500.0, end_post_type=3)
assert rigid["shear_buckling_resistance"] > nonrigid["shear_buckling_resistance"] > unstiff["shear_buckling_resistance"]
assert unstiff["flange_shear_buckling_resistance"] == 0.0

# EN 1993-1-5 Cl. 5.4(1) / Cl. 7.1(1): M_f,Rd uses gamma_m0 (1.0), not gamma_m1 (1.1)
m0_check = shear_buckling(
    web_depth=1200.0,
    web_thickness=8.0,
    stiffener_spacing=1500.0,
    flange_width=300.0,
    flange_thickness=20.0,
    web_yield_strength=355.0,
    flange_yield_strength=355.0,
    end_post_type=1,
    applied_moment=1500.0,
    gamma_m0=1.0,
    gamma_m1=1.1,
)
assert math.isclose(m0_check["flange_moment_resistance"], 2598.60, rel_tol=1e-4)
assert math.isclose(m0_check["flange_shear_buckling_resistance"], 64.5564, rel_tol=1e-3)
assert math.isclose(m0_check["shear_buckling_resistance"], 1063.23, rel_tol=1e-3)

# EN 1993-1-5 Cl. 5.4(1): PFC one-sided flange width cap t_w + 15 epsilon_f t_f vs two-sided t_w + 30 epsilon_f t_f
pfc_wide = pfc_shear_web(
    section_depth=500.0,
    section_width=250.0,
    web_thickness=6.0,
    flange_thickness=10.0,
    root_radius=8.0,
    end_post_type=1,
    stiffener_spacing=900.0,
)
sb_one_sided = shear_buckling(
    web_depth=480.0,
    web_thickness=6.0,
    stiffener_spacing=900.0,
    web_yield_strength=355.0,
    flange_width=250.0,
    flange_thickness=10.0,
    flange_yield_strength=355.0,
    end_post_type=1,
    flange_overhang_sides=1,
    applied_moment=0.0,
)
sb_two_sided = shear_buckling(
    web_depth=480.0,
    web_thickness=6.0,
    stiffener_spacing=900.0,
    web_yield_strength=355.0,
    flange_width=250.0,
    flange_thickness=10.0,
    flange_yield_strength=355.0,
    end_post_type=1,
    flange_overhang_sides=2,
    applied_moment=0.0,
)
assert math.isclose(
    pfc_wide["flange_shear_buckling_resistance"],
    sb_one_sided["flange_shear_buckling_resistance"],
    rel_tol=1e-12,
)
assert sb_one_sided["effective_flange_width"] < sb_two_sided["effective_flange_width"]
assert pfc_wide["flange_shear_buckling_resistance"] < sb_two_sided["flange_shear_buckling_resistance"]

prev_v_bf = math.inf
for moment in (0.0, 600.0, 1400.0, 2200.0, 5000.0):
    out = shear_buckling(web_depth=1000.0, web_thickness=10.0, stiffener_spacing=1500.0, end_post_type=1, applied_moment=moment)
    assert out["flange_shear_buckling_resistance"] <= prev_v_bf + 1e-12
    prev_v_bf = out["flange_shear_buckling_resistance"]
assert prev_v_bf == 0.0

prev_v_b = 0.0
for t_w in (6.0, 8.0, 10.0, 14.0, 20.0):
    out = shear_buckling(web_depth=1000.0, web_thickness=t_w, stiffener_spacing=1500.0, end_post_type=1)
    assert out["shear_buckling_resistance"] > prev_v_b
    prev_v_b = out["shear_buckling_resistance"]

# Slender welded plate girder governing shear monotonicity in a_st
prev_gov = math.inf
for a_st in (800.0, 1500.0, 3000.0):
    out = welded_i_shear_web(
        section_depth=1000.0,
        section_width=300.0,
        web_thickness=8.0,
        flange_thickness=20.0,
        weld_throat=6.0,
        end_post_type=1,
        stiffener_spacing=a_st,
    )
    assert out["governing_shear_resistance"] <= out["plastic_shear_resistance"] + 1e-12
    assert out["governing_shear_resistance"] < prev_gov
    prev_gov = out["governing_shear_resistance"]

# 2. Hollow web bearing: EN 1993-1-8 Tables 7.11 & 7.13 benchmarks & HF == CF equality
for process in (1, 2):
    shs_int = shs_shear_web(
        section_depth=150.0,
        wall_thickness=8.0,
        manufacturing_process=process,
        steel_grade=355,
        stiff_bearing_length=100.0,
        load_position=1,
    )
    shs_end = shs_shear_web(
        section_depth=150.0,
        wall_thickness=8.0,
        manufacturing_process=process,
        steel_grade=355,
        stiff_bearing_length=100.0,
        load_position=2,
    )
    assert math.isclose(shs_int["transverse_force_resistance"], 547.273, rel_tol=1e-4)
    assert math.isclose(shs_end["transverse_force_resistance"], 469.091, rel_tol=1e-4)

    rhs_int = rhs_shear_web(
        section_depth=200.0,
        section_width=100.0,
        wall_thickness=8.0,
        manufacturing_process=process,
        steel_grade=355,
        stiff_bearing_length=100.0,
        load_position=1,
    )
    rhs_end = rhs_shear_web(
        section_depth=200.0,
        section_width=100.0,
        wall_thickness=8.0,
        manufacturing_process=process,
        steel_grade=355,
        stiff_bearing_length=100.0,
        load_position=2,
    )
    assert math.isclose(rhs_int["transverse_force_resistance"], 410.515, rel_tol=1e-4)
    assert math.isclose(rhs_end["transverse_force_resistance"], 351.870, rel_tol=1e-4)

for s_s in (0.0, 50.0, 100.0, 200.0):
    interior = hollow_web_bearing(stiff_bearing_length=s_s, load_position=1)
    end_sup = hollow_web_bearing(stiff_bearing_length=s_s, load_position=2)
    assert interior["transverse_force_resistance"] > end_sup["transverse_force_resistance"]
    for out in (interior, end_sup):
        assert 0.0 < out["sidewall_buckling_factor"] <= 1.0
        assert out["transverse_force_resistance"] <= out["sidewall_yielding_resistance"] + 1e-12
        assert out["transverse_force_resistance"] <= out["sidewall_buckling_resistance"] + 1e-12

prev_f = 0.0
for t_w in (5.0, 8.0, 12.0, 16.0):
    out = hollow_web_bearing(section_depth=200.0, wall_thickness=t_w, stiff_bearing_length=100.0)
    assert out["transverse_force_resistance"] > prev_f
    prev_f = out["transverse_force_resistance"]

# 3. RHS(h = b) == SHS(h) across both manufacturing processes and load positions
for process in (1, 2):
    for pos in (1, 2):
        shs = shs_shear_web(
            section_depth=200.0,
            wall_thickness=10.0,
            manufacturing_process=process,
            load_position=pos,
            stiff_bearing_length=120.0,
            applied_transverse_force=220.0,
        )
        rhs = rhs_shear_web(
            section_depth=200.0,
            section_width=200.0,
            wall_thickness=10.0,
            manufacturing_process=process,
            load_position=pos,
            stiff_bearing_length=120.0,
            applied_transverse_force=220.0,
        )
        assert set(shs.keys()) == set(rhs.keys())
        for key in shs:
            assert math.isclose(shs[key], rhs[key], rel_tol=1e-12), f"RHS/SHS mismatch on {key}"

# 4. Split tee single-flange local stem bearing dispersion (no load_type = 2) and outstand slenderness check
tee_int = tee_shear_web(bearing_position=1, stiff_bearing_length=100.0)
tee_end_short = tee_shear_web(bearing_position=2, stiff_bearing_length=100.0, end_distance=10.0)
tee_end_long = tee_shear_web(bearing_position=2, stiff_bearing_length=100.0, end_distance=100.0)
assert tee_int["stem_outstand_slenderness"] <= tee_int["stem_outstand_class3_limit"]
assert tee_end_short["stem_bearing_yielding_resistance"] < tee_int["stem_bearing_yielding_resistance"]
assert math.isclose(
    tee_end_long["stem_bearing_yielding_resistance"],
    tee_int["stem_bearing_yielding_resistance"],
    rel_tol=1e-12,
)
tee_slender = tee_shear_web(
    section_breadth=191.3,
    section_depth=230.0,
    web_thickness=9.9,
    flange_thickness=16.0,
    root_radius=10.2,
)
assert tee_slender["stem_outstand_slenderness"] > tee_slender["stem_outstand_class3_limit"]

# 5. EHS(h = b) == CHS across hot-finished and cold-formed processes
for process in (1, 2):
    ehs = ehs_shear(
        major_outer_diameter=219.1,
        minor_outer_diameter=219.1,
        wall_thickness=10.0,
        manufacturing_process=process,
        applied_shear_z=500.0,
        applied_shear_y=500.0,
    )
    chs = chs_shear(
        outside_diameter=219.1,
        wall_thickness=10.0,
        manufacturing_process=process,
        applied_shear=500.0,
    )
    assert math.isclose(ehs["area"], chs["area"], rel_tol=1e-12)
    assert math.isclose(ehs["shear_area_z"], chs["shear_area_z"], rel_tol=1e-12)
    assert math.isclose(ehs["shear_area_y"], chs["shear_area_y"], rel_tol=1e-12)
    assert math.isclose(ehs["plastic_shear_resistance_z"], chs["plastic_shear_resistance"], rel_tol=1e-12)
    assert math.isclose(ehs["plastic_shear_resistance_y"], chs["plastic_shear_resistance"], rel_tol=1e-12)
    assert math.isclose(ehs["high_shear_reduction_factor_z"], chs["high_shear_reduction_factor"], rel_tol=1e-12)
    assert math.isclose(ehs["high_shear_reduction_factor_y"], chs["high_shear_reduction_factor"], rel_tol=1e-12)
`;

    const res = spawnSync(python, ['-c', invariantScript], {
      cwd: tempDir,
      encoding: 'utf8',
    });
    expect(res.status, `${res.stdout}\n${res.stderr}`).toBe(0);
  }, 30_000);
});

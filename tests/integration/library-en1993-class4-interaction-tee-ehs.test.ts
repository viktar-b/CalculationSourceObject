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

const NEW_MODULES = [
  'shared/en1993/resistance/interaction_cm_factors.cso.py',
  'steel/en1993/tee_split_from_i/interaction.cso.py',
  'steel/en1993/tee_split_from_i/beam_check.cso.py',
  'steel/en1993/tee_split_from_i/beam_column_check.cso.py',
  'steel/en1993/ehs/interaction.cso.py',
  'steel/en1993/ehs/beam_check.cso.py',
  'steel/en1993/ehs/beam_column_check.cso.py',
] as const;

const NEW_CHECK_ASSEMBLIES = [
  'steel/en1993/tee_split_from_i/beam_check.cso.py',
  'steel/en1993/tee_split_from_i/beam_column_check.cso.py',
  'steel/en1993/ehs/beam_check.cso.py',
  'steel/en1993/ehs/beam_column_check.cso.py',
] as const;

const UPDATED_MODULES = [
  'shared/en1993/resistance/interaction_cross_section.cso.py',
  'shared/en1993/resistance/interaction_member_annex_b.cso.py',
  'steel/en1993/hot_rolled_i/interaction.cso.py',
  'steel/en1993/hot_rolled_i/beam_column_check.cso.py',
  'steel/en1993/welded_i/interaction.cso.py',
  'steel/en1993/welded_i/beam_column_check.cso.py',
  'steel/en1993/pfc/interaction.cso.py',
  'steel/en1993/pfc/beam_column_check.cso.py',
  'steel/en1993/chs/interaction.cso.py',
  'steel/en1993/chs/beam_column_check.cso.py',
  'steel/en1993/shs/interaction.cso.py',
  'steel/en1993/shs/beam_column_check.cso.py',
  'steel/en1993/rhs/interaction.cso.py',
  'steel/en1993/rhs/beam_column_check.cso.py',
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
  return { checks, applicability, rootOutputs };
}

beforeAll(() => {
  tempDir = mkdtempSync(join(tmpdir(), 'cso-en1993-class4-tee-ehs-'));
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

describe('EN 1993-1-1 Class 4 & high-shear interaction, Table B.3 C_m, and Split Tee + EHS checks', () => {
  test('bindings check and strict lint pass across all 7 new and 14 updated modules', () => {
    const bindingsCheck = runCso(['bindings', workCalcs, '--check']);
    expect(bindingsCheck.status, bindingsCheck.stderr).toBe(0);

    for (const relSource of [...NEW_MODULES, ...UPDATED_MODULES]) {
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
  }, 120_000);

  test('multi-branch cso verify passes across Table B.3 C_m, Class 4 profiles, Tee, and EHS checks', () => {
    const validCases: {
      label: string;
      source: string;
      inputs?: Record<string, number>;
    }[] = [
      {
        label: 'C_m linear psi = -0.5',
        source: 'shared/en1993/resistance/interaction_cm_factors.cso.py',
        inputs: { diagram_type: 1, moment_ratio: -0.5 },
      },
      {
        label: 'C_m UDL span governing',
        source: 'shared/en1993/resistance/interaction_cm_factors.cso.py',
        inputs: { diagram_type: 2, moment_regime: 1, moment_ratio: -0.5 },
      },
      {
        label: 'C_m UDL end governing negative ratio',
        source: 'shared/en1993/resistance/interaction_cm_factors.cso.py',
        inputs: { diagram_type: 2, moment_regime: 2, moment_ratio: -0.6 },
      },
      {
        label: 'C_m point load end governing negative ratio',
        source: 'shared/en1993/resistance/interaction_cm_factors.cso.py',
        inputs: { diagram_type: 3, moment_regime: 2, moment_ratio: -0.75 },
      },
      {
        label: 'Layer B Class 4 cross-section with shift',
        source: 'shared/en1993/resistance/interaction_cross_section.cso.py',
        inputs: {
          section_class: 4,
          profile_family: 4,
          delta_moment_y: 18.0,
          delta_moment_z: 6.0,
        },
      },
      {
        label: 'Layer B Class 4 Annex B with shift',
        source: 'shared/en1993/resistance/interaction_member_annex_b.cso.py',
        inputs: {
          section_class: 4,
          torsional_susceptibility: 2,
          delta_moment_y: 18.0,
          delta_moment_z: 6.0,
        },
      },
      {
        label: 'hot_rolled_i Class 4 interaction',
        source: 'steel/en1993/hot_rolled_i/interaction.cso.py',
        inputs: {
          section_depth: 450,
          section_width: 190,
          web_thickness: 9,
          flange_thickness: 14,
          root_radius: 10,
        },
      },
      {
        label: 'welded_i Class 4 interaction',
        source: 'steel/en1993/welded_i/interaction.cso.py',
        inputs: {
          section_depth: 800,
          section_width: 250,
          web_thickness: 8,
          flange_thickness: 14,
          weld_throat: 5,
        },
      },
      {
        label: 'pfc Class 4 interaction',
        source: 'steel/en1993/pfc/interaction.cso.py',
        inputs: {
          section_depth: 430,
          section_width: 100,
          web_thickness: 6,
          flange_thickness: 14,
          root_radius: 10,
        },
      },
      {
        label: 'chs Class 4 interaction',
        source: 'steel/en1993/chs/interaction.cso.py',
        inputs: { outside_diameter: 406.4, wall_thickness: 5.0 },
      },
      {
        label: 'shs Class 4 interaction',
        source: 'steel/en1993/shs/interaction.cso.py',
        inputs: { section_depth: 250, wall_thickness: 5 },
      },
      {
        label: 'rhs Class 4 interaction',
        source: 'steel/en1993/rhs/interaction.cso.py',
        inputs: { section_depth: 400, section_width: 260, wall_thickness: 5 },
      },
      {
        label: 'tee interaction default Class 4',
        source: 'steel/en1993/tee_split_from_i/interaction.cso.py',
      },
      {
        label: 'tee interaction stem-compressed',
        source: 'steel/en1993/tee_split_from_i/interaction.cso.py',
        inputs: { bending_direction: 2, applied_moment_y: 25 },
      },
      {
        label: 'tee beam check default',
        source: 'steel/en1993/tee_split_from_i/beam_check.cso.py',
      },
      {
        label: 'tee beam-column check default',
        source: 'steel/en1993/tee_split_from_i/beam_column_check.cso.py',
      },
      {
        label: 'ehs interaction default',
        source: 'steel/en1993/ehs/interaction.cso.py',
      },
      {
        label: 'ehs interaction Class 4 Table B.2',
        source: 'steel/en1993/ehs/interaction.cso.py',
        inputs: {
          major_outer_diameter: 500,
          minor_outer_diameter: 250,
          wall_thickness: 6,
          torsional_susceptibility: 2,
          buckling_length_lt: 12000,
        },
      },
      {
        label: 'ehs beam check default',
        source: 'steel/en1993/ehs/beam_check.cso.py',
      },
      {
        label: 'ehs beam-column check default',
        source: 'steel/en1993/ehs/beam_column_check.cso.py',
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
  }, 240_000);

  test('Split Tee and EHS beam and beam-column checks produce Pass, Fail, high-shear reduction, and Not-applicable outcomes', () => {
    // 1. Split Tee beam_check: Pass, Fail, slender-stem shear Not-applicable
    const teeBeamSafe = executeAndDeriveOutcomes(
      'steel/en1993/tee_split_from_i/beam_check.cso.py',
    );
    expect(teeBeamSafe.applicability['shear-buckling-exemption']).toBe(
      'applicable',
    );
    for (const id of [
      'shear-utilization',
      'bending-utilization',
      'ltb-utilization',
      'web-transverse-force-utilization',
      'governing-utilization',
    ]) {
      expect(teeBeamSafe.checks[id], `tee beam safe ${id}`).toBe('pass');
    }

    const teeBeamFail = executeAndDeriveOutcomes(
      'steel/en1993/tee_split_from_i/beam_check.cso.py',
      { applied_moment_y: 450 },
    );
    expect(teeBeamFail.checks['bending-utilization']).toBe('fail');
    expect(teeBeamFail.checks['governing-utilization']).toBe('fail');

    const teeBeamNa = executeAndDeriveOutcomes(
      'steel/en1993/tee_split_from_i/beam_check.cso.py',
      {
        section_breadth: 200,
        section_depth: 500,
        web_thickness: 5,
        flange_thickness: 12,
        root_radius: 10,
      },
    );
    expect(teeBeamNa.applicability['shear-buckling-exemption']).toBe(
      'not-applicable',
    );
    expect(teeBeamNa.checks['shear-utilization']).toBe('not-applicable');
    expect(teeBeamNa.checks['governing-utilization']).toBe('not-applicable');

    // 2. Split Tee beam_column_check: Pass, Fail, high-shear reduced interaction, slender-stem NA
    const teeBcSafe = executeAndDeriveOutcomes(
      'steel/en1993/tee_split_from_i/beam_column_check.cso.py',
    );
    expect(teeBcSafe.applicability['shear-buckling-exemption']).toBe(
      'applicable',
    );
    for (const id of [
      'compression-utilization',
      'shear-utilization',
      'bending-utilization',
      'cross-section-interaction-utilization',
      'member-interaction-6-61',
      'member-interaction-6-62',
      'governing-utilization',
    ]) {
      expect(teeBcSafe.checks[id], `tee bc safe ${id}`).toBe('pass');
    }

    const teeBcFail = executeAndDeriveOutcomes(
      'steel/en1993/tee_split_from_i/beam_column_check.cso.py',
      { applied_axial_force: 900, applied_moment_y: 120 },
    );
    expect(teeBcFail.checks['governing-utilization']).toBe('fail');

    const teeBcHighShear = executeAndDeriveOutcomes(
      'steel/en1993/tee_split_from_i/beam_column_check.cso.py',
      { applied_shear: 520 },
    );
    expect(teeBcHighShear.checks['shear-utilization']).toBe('pass');
    expect(
      teeBcHighShear.checks['cross-section-interaction-utilization'],
    ).not.toBe('not-applicable');
    expect(
      teeBcHighShear.rootOutputs.cross_section_interaction_utilization,
    ).toBeGreaterThan(
      teeBcSafe.rootOutputs.cross_section_interaction_utilization,
    );
    expect(
      teeBcHighShear.rootOutputs.active_bending_resistance,
    ).toBeLessThanOrEqual(teeBcSafe.rootOutputs.active_bending_resistance);

    // 3. EHS beam_check: Pass, Fail, Class 4 shell-shear Not-applicable
    const ehsBeamSafe = executeAndDeriveOutcomes(
      'steel/en1993/ehs/beam_check.cso.py',
    );
    expect(ehsBeamSafe.applicability['ehs-shell-shear-exemption']).toBe(
      'applicable',
    );
    for (const id of [
      'shear-utilization',
      'bending-utilization',
      'ltb-utilization',
      'governing-utilization',
    ]) {
      expect(ehsBeamSafe.checks[id], `ehs beam safe ${id}`).toBe('pass');
    }

    const ehsBeamFail = executeAndDeriveOutcomes(
      'steel/en1993/ehs/beam_check.cso.py',
      { applied_moment_y: 450 },
    );
    expect(ehsBeamFail.checks['governing-utilization']).toBe('fail');

    const ehsBeamClass4Na = executeAndDeriveOutcomes(
      'steel/en1993/ehs/beam_check.cso.py',
      {
        major_outer_diameter: 500,
        minor_outer_diameter: 250,
        wall_thickness: 5,
      },
    );
    expect(ehsBeamClass4Na.applicability['ehs-shell-shear-exemption']).toBe(
      'not-applicable',
    );
    expect(ehsBeamClass4Na.checks['shear-utilization']).toBe('not-applicable');
    expect(ehsBeamClass4Na.checks['governing-utilization']).toBe(
      'not-applicable',
    );

    // 4. EHS beam_column_check: Pass, Fail, high-shear reduced interaction, Class 4 shell-shear NA
    const ehsBcSafe = executeAndDeriveOutcomes(
      'steel/en1993/ehs/beam_column_check.cso.py',
    );
    expect(ehsBcSafe.applicability['ehs-shell-shear-exemption']).toBe(
      'applicable',
    );
    for (const id of [
      'compression-utilization',
      'shear-utilization',
      'bending-utilization',
      'cross-section-interaction-utilization',
      'member-interaction-6-61',
      'member-interaction-6-62',
      'governing-utilization',
    ]) {
      expect(ehsBcSafe.checks[id], `ehs bc safe ${id}`).toBe('pass');
    }

    const ehsBcFail = executeAndDeriveOutcomes(
      'steel/en1993/ehs/beam_column_check.cso.py',
      { applied_axial_force: 950, applied_moment_y: 120 },
    );
    expect(ehsBcFail.checks['governing-utilization']).toBe('fail');

    const ehsBcHighShear = executeAndDeriveOutcomes(
      'steel/en1993/ehs/beam_column_check.cso.py',
      { applied_shear: 420 },
    );
    expect(ehsBcHighShear.checks['shear-utilization']).toBe('pass');
    expect(
      ehsBcHighShear.checks['cross-section-interaction-utilization'],
    ).not.toBe('not-applicable');
    expect(
      ehsBcHighShear.rootOutputs.cross_section_interaction_utilization,
    ).toBeGreaterThan(
      ehsBcSafe.rootOutputs.cross_section_interaction_utilization,
    );
    expect(
      ehsBcHighShear.rootOutputs.active_bending_resistance,
    ).toBeLessThanOrEqual(ehsBcSafe.rootOutputs.active_bending_resistance);

    const ehsBcClass4Na = executeAndDeriveOutcomes(
      'steel/en1993/ehs/beam_column_check.cso.py',
      {
        major_outer_diameter: 500,
        minor_outer_diameter: 250,
        wall_thickness: 5,
      },
    );
    expect(ehsBcClass4Na.applicability['ehs-shell-shear-exemption']).toBe(
      'not-applicable',
    );
    expect(ehsBcClass4Na.checks['shear-utilization']).toBe('not-applicable');
    expect(
      ehsBcClass4Na.checks['cross-section-interaction-utilization'],
    ).not.toBe('not-applicable');
  }, 180_000);

  test('html --check-layout passes across all 7 new modules with check and applicability badges on check assemblies', () => {
    for (const relSource of NEW_MODULES) {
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

      if ((NEW_CHECK_ASSEMBLIES as readonly string[]).includes(relSource)) {
        const rendered = readFileSync(outHtml, 'utf8');
        expect(rendered, relSource).toContain(
          'data-check="governing-utilization"',
        );
        expect(rendered, relSource).toContain('data-check-result="pass"');
        expect(rendered, relSource).toContain(
          'data-applicability-result="applicable"',
        );
      }
    }
  }, 240_000);

  test('non-duplicative physics invariants hold across Table B.3 C_m, Class 4 shifts, high-shear continuity, and EHS/CHS + RHS/SHS limits', () => {
    const script = `
import math
import sys

sys.path.insert(0, ${JSON.stringify(workCalcs)})

from _cso_bindings.shared.en1993.resistance.interaction_cm_factors import calculate as calc_cm
from _cso_bindings.shared.en1993.resistance.interaction_cross_section import calculate as calc_cs
from _cso_bindings.shared.en1993.resistance.interaction_member_annex_b import calculate as calc_ab
from _cso_bindings.steel.en1993.hot_rolled_i.beam_column_check import calculate as i_bc
from _cso_bindings.steel.en1993.welded_i.beam_column_check import calculate as wi_bc
from _cso_bindings.steel.en1993.pfc.interaction import calculate as pfc_int
from _cso_bindings.steel.en1993.pfc.beam_column_check import calculate as pfc_bc
from _cso_bindings.steel.en1993.chs.interaction import calculate as chs_int
from _cso_bindings.steel.en1993.chs.beam_check import calculate as chs_beam
from _cso_bindings.steel.en1993.chs.beam_column_check import calculate as chs_bc
from _cso_bindings.steel.en1993.shs.interaction import calculate as shs_int
from _cso_bindings.steel.en1993.shs.beam_column_check import calculate as shs_bc
from _cso_bindings.steel.en1993.rhs.interaction import calculate as rhs_int
from _cso_bindings.steel.en1993.rhs.beam_column_check import calculate as rhs_bc
from _cso_bindings.steel.en1993.tee_split_from_i.interaction import calculate as tee_int
from _cso_bindings.steel.en1993.tee_split_from_i.beam_column_check import calculate as tee_bc
from _cso_bindings.steel.en1993.ehs.interaction import calculate as ehs_int
from _cso_bindings.steel.en1993.ehs.beam_check import calculate as ehs_beam
from _cso_bindings.steel.en1993.ehs.beam_column_check import calculate as ehs_bc

# 1. Table B.3 C_m bounds, monotonicity, and regime-boundary continuity
for dtype in (1, 2, 3):
    for regime in (1, 2):
        for r in (-1.0, -0.5, -0.2, 0.0, 0.25, 0.5, 1.0):
            val = calc_cm(diagram_type=dtype, moment_regime=regime, moment_ratio=r)["equivalent_moment_factor"]
            assert 0.4 <= val <= 1.0 + 1e-12

for dtype in (2, 3):
    for boundary in (-1.0, 1.0):
        c_span = calc_cm(diagram_type=dtype, moment_regime=1, moment_ratio=boundary)["equivalent_moment_factor"]
        c_end = calc_cm(diagram_type=dtype, moment_regime=2, moment_ratio=boundary)["equivalent_moment_factor"]
        assert math.isclose(c_span, c_end, rel_tol=1e-12), (dtype, boundary, c_span, c_end)

# 2. Layer B Class 4 zero-shift equals Class 3 elastic, and positive shift strictly increases utilization
cs_c3 = calc_cs(section_class=3, profile_family=4)
cs_c4_0 = calc_cs(section_class=4, profile_family=4, delta_moment_y=0.0, delta_moment_z=0.0)
cs_c4_s = calc_cs(section_class=4, profile_family=4, delta_moment_y=20.0, delta_moment_z=5.0)
assert math.isclose(cs_c3["cross_section_utilization"], cs_c4_0["cross_section_utilization"], rel_tol=1e-12)
assert cs_c4_s["cross_section_utilization"] > cs_c4_0["cross_section_utilization"]

ab_c3 = calc_ab(section_class=3, torsional_susceptibility=2)
ab_c4_0 = calc_ab(section_class=4, torsional_susceptibility=2, delta_moment_y=0.0, delta_moment_z=0.0)
ab_c4_s = calc_ab(section_class=4, torsional_susceptibility=2, delta_moment_y=20.0, delta_moment_z=5.0)
for k in ("k_yy", "k_yz", "k_zy", "k_zz", "interaction_ratio_6_61", "interaction_ratio_6_62"):
    assert math.isclose(ab_c3[k], ab_c4_0[k], rel_tol=1e-12)
assert ab_c4_s["governing_interaction_ratio"] > ab_c4_0["governing_interaction_ratio"]

# 3. High-shear continuity at V_Ed = 0.5 V_pl,Rd and strict reduction at 0.8 V_pl,Rd across all 8 beam_column_check profiles
for label, fn, short_kw in (
    ("hot_rolled_i", i_bc, dict(buckling_length_y=400.0, buckling_length_z=400.0, buckling_length_t=400.0, torsional_susceptibility=1)),
    ("welded_i", wi_bc, dict(buckling_length_y=400.0, buckling_length_z=400.0, buckling_length_t=400.0, torsional_susceptibility=1)),
    ("pfc", pfc_bc, dict(buckling_length_y=400.0, buckling_length_z=400.0, buckling_length_t=400.0, torsional_susceptibility=1)),
    ("chs", chs_bc, dict(buckling_length_y=400.0, buckling_length_z=400.0)),
    ("shs", shs_bc, dict(buckling_length_y=400.0, buckling_length_z=400.0)),
    ("rhs", rhs_bc, dict(buckling_length_y=400.0, buckling_length_z=400.0, torsional_susceptibility=1)),
    ("tee_split_from_i", tee_bc, dict(section_breadth=180.0, section_depth=140.0, web_thickness=16.0, flange_thickness=18.0, root_radius=12.0, buckling_length_y=400.0, buckling_length_z=400.0, buckling_length_t=400.0, torsional_susceptibility=1)),
    ("ehs", ehs_bc, dict(buckling_length_y=400.0, buckling_length_z=400.0, torsional_susceptibility=1)),
):
    base = fn(applied_shear=0.0)
    v_pl = base["plastic_shear_resistance"]
    at_half = fn(applied_shear=0.5 * v_pl)
    above_half = fn(applied_shear=0.8 * v_pl)
    for k in (
        "governing_buckling_resistance",
        "active_bending_resistance",
        "cross_section_interaction_utilization",
        "member_interaction_utilization_6_61",
        "member_interaction_utilization_6_62",
    ):
        assert math.isclose(base[k], at_half[k], rel_tol=1e-12), (label, k, base[k], at_half[k])
    assert above_half["cross_section_interaction_utilization"] > at_half["cross_section_interaction_utilization"], label
    assert above_half["active_bending_resistance"] <= at_half["active_bending_resistance"], label
    assert above_half["governing_buckling_resistance"] <= at_half["governing_buckling_resistance"], label
    v_pl_short = fn(**short_kw, applied_shear=0.0)["plastic_shear_resistance"]
    short_half = fn(**short_kw, applied_shear=0.5 * v_pl_short)
    short_hi = fn(**short_kw, applied_shear=0.8 * v_pl_short)
    assert short_hi["active_bending_resistance"] < short_half["active_bending_resistance"], label
    assert short_hi["governing_buckling_resistance"] < short_half["governing_buckling_resistance"], label

# 4. Split Tee flange-compressed vs stem-compressed interaction ordering & Class 4 centroid shift
t_def = tee_int()
assert t_def["section_class"] == 4 and t_def["delta_moment_y"] > 0.0
stocky = dict(section_breadth=180.0, section_depth=140.0, web_thickness=16.0, flange_thickness=18.0, root_radius=12.0, applied_axial_force=250.0, applied_moment_y=25.0, applied_moment_z=5.0, buckling_length_lt=5000.0)
t_fl = tee_int(**stocky, bending_direction=1)
t_st = tee_int(**stocky, bending_direction=2)
assert t_fl["section_class"] == 1 and t_st["section_class"] == 1
assert t_st["buckling_moment_resistance_y"] < t_fl["buckling_moment_resistance_y"]
assert t_st["member_interaction_ratio"] > t_fl["member_interaction_ratio"]

# PFC Class 4 check
pfc_c4 = pfc_int(section_depth=430.0, section_width=100.0, web_thickness=6.0, flange_thickness=14.0, root_radius=10.0)
assert pfc_c4["section_class"] == 4 and pfc_c4["governing_utilization"] > 0.0

# 5. Degenerate geometry identities: EHS(h=b) == CHS (Class 1 & 4; low & high shear) and RHS(h=b) == SHS (Class 4; low & high shear)
for d, t, n, my, mz in ((168.3, 6.3, 220.0, 16.0, 6.0), (406.4, 5.0, 400.0, 50.0, 15.0)):
    ei = ehs_int(major_outer_diameter=d, minor_outer_diameter=d, wall_thickness=t, applied_axial_force=n, applied_moment_y=my, applied_moment_z=mz)
    ci = chs_int(outside_diameter=d, wall_thickness=t, applied_axial_force=n, applied_moment_y=my, applied_moment_z=mz)
    for k in ("section_class", "compression_resistance", "bending_resistance_y", "cross_section_utilization", "member_interaction_ratio", "governing_utilization"):
        assert math.isclose(ei[k], ci[k], rel_tol=1e-12), (d, k, ei[k], ci[k])
    for v_ed in (100.0, 350.0):
        ebc = ehs_bc(major_outer_diameter=d, minor_outer_diameter=d, wall_thickness=t, applied_axial_force=n, applied_moment_y=my, applied_moment_z=mz, applied_shear=v_ed)
        cbc = chs_bc(outside_diameter=d, wall_thickness=t, applied_axial_force=n, applied_moment_y=my, applied_moment_z=mz, applied_shear=v_ed)
        for k in ("section_class", "governing_buckling_resistance", "plastic_shear_resistance", "active_bending_resistance", "cross_section_interaction_utilization", "governing_utilization"):
            assert math.isclose(ebc[k], cbc[k], rel_tol=1e-12), (d, v_ed, k, ebc[k], cbc[k])

eb = ehs_beam(major_outer_diameter=193.7, minor_outer_diameter=193.7, wall_thickness=8.0, applied_moment_y=60.0, applied_shear=140.0)
cb = chs_beam(outside_diameter=193.7, wall_thickness=8.0, applied_moment_y=60.0, applied_shear=140.0)
for k in ("section_class", "plastic_shear_resistance", "bending_resistance", "governing_bending_resistance", "governing_utilization"):
    assert math.isclose(eb[k], cb[k], rel_tol=1e-12), (k, eb[k], cb[k])

ri = rhs_int(section_depth=250.0, section_width=250.0, wall_thickness=5.0, torsional_susceptibility=1, applied_axial_force=350.0, applied_moment_y=40.0, applied_moment_z=15.0)
si = shs_int(section_depth=250.0, wall_thickness=5.0, applied_axial_force=350.0, applied_moment_y=40.0, applied_moment_z=15.0)
for k in ("section_class", "compression_resistance", "bending_resistance_y", "cross_section_utilization", "member_interaction_ratio", "governing_utilization"):
    assert math.isclose(ri[k], si[k], rel_tol=1e-12), (k, ri[k], si[k])
for v_ed in (120.0, 450.0):
    rbc = rhs_bc(section_depth=250.0, section_width=250.0, wall_thickness=5.0, torsional_susceptibility=1, applied_axial_force=300.0, applied_moment_y=35.0, applied_moment_z=12.0, applied_shear=v_ed)
    sbc = shs_bc(section_depth=250.0, wall_thickness=5.0, applied_axial_force=300.0, applied_moment_y=35.0, applied_moment_z=12.0, applied_shear=v_ed)
    for k in ("section_class", "governing_buckling_resistance", "plastic_shear_resistance", "active_bending_resistance", "cross_section_interaction_utilization", "governing_utilization"):
        assert math.isclose(rbc[k], sbc[k], rel_tol=1e-12), (v_ed, k, rbc[k], sbc[k])
`;
    const res = spawnSync(python, ['-I', '-X', 'utf8', '-c', script], {
      cwd: tempDir,
      encoding: 'utf8',
    });
    expect(res.status, `${res.stdout}\n${res.stderr}`).toBe(0);
  }, 60_000);
});

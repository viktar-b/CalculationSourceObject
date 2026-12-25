import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CommandReportSchema, ReportManifestSchema } from '@cs-object/core';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { resolvePython } from '../../scripts/resolve-python.ts';

const repoRoot = fileURLToPath(new URL('../..', import.meta.url));
const cli = join(repoRoot, 'packages/cso-cli/dist/cli.js');
const libraryCalcs = join(repoRoot, 'library/calculations');
const reportsManifestPath = join(repoRoot, 'library/reports.json');
const python = resolvePython(repoRoot);

const SHARED_CRITICAL_TEMP = {
  id: 'en1993-fire-critical-temperature',
  source: 'standards/en1993/gen1/cen/clauses/fire/critical_temperature.cso.py',
} as const;

const DETAILING_FIRE_MODULES = [
  {
    id: 'en1993-hot-formed-i-detailing-fire',
    profile: 'hot_rolled_i',
    source:
      'standards/en1993/gen1/cen/assemblies/hot_rolled_i/detailing_fire.cso.py',
  },
  {
    id: 'en1993-welded-i-detailing-fire',
    profile: 'welded_i',
    source:
      'standards/en1993/gen1/cen/assemblies/welded_i/detailing_fire.cso.py',
  },
  {
    id: 'en1993-pfc-detailing-fire',
    profile: 'pfc',
    source: 'standards/en1993/gen1/cen/assemblies/pfc/detailing_fire.cso.py',
  },
  {
    id: 'en1993-tee-split-from-i-detailing-fire',
    profile: 'tee_split_from_i',
    source:
      'standards/en1993/gen1/cen/assemblies/tee_split_from_i/detailing_fire.cso.py',
  },
  {
    id: 'en1993-chs-detailing-fire',
    profile: 'chs',
    source: 'standards/en1993/gen1/cen/assemblies/chs/detailing_fire.cso.py',
  },
  {
    id: 'en1993-shs-detailing-fire',
    profile: 'shs',
    source: 'standards/en1993/gen1/cen/assemblies/shs/detailing_fire.cso.py',
  },
  {
    id: 'en1993-rhs-detailing-fire',
    profile: 'rhs',
    source: 'standards/en1993/gen1/cen/assemblies/rhs/detailing_fire.cso.py',
  },
  {
    id: 'en1993-ehs-detailing-fire',
    profile: 'ehs',
    source: 'standards/en1993/gen1/cen/assemblies/ehs/detailing_fire.cso.py',
  },
  {
    id: 'en1993-equal-leg-angle-detailing-fire',
    profile: 'equal_leg_angle',
    source:
      'standards/en1993/gen1/cen/assemblies/equal_leg_angle/detailing_fire.cso.py',
  },
  {
    id: 'en1993-unequal-leg-angle-detailing-fire',
    profile: 'unequal_angle',
    source:
      'standards/en1993/gen1/cen/assemblies/unequal_angle/detailing_fire.cso.py',
  },
  {
    id: 'en1993-back-to-back-equal-angles-detailing-fire',
    profile: 'back_to_back_equal_angles',
    source:
      'standards/en1993/gen1/cen/assemblies/back_to_back_equal_angles/detailing_fire.cso.py',
  },
  {
    id: 'en1993-back-to-back-unequal-angles-detailing-fire',
    profile: 'back_to_back_unequal_angles',
    source:
      'standards/en1993/gen1/cen/assemblies/back_to_back_unequal_angles/detailing_fire.cso.py',
  },
] as const;

const PROPERTIES_MODULES = DETAILING_FIRE_MODULES.map(
  (item) =>
    `standards/en1993/gen1/cen/assemblies/${item.profile}/properties.cso.py`,
);

let tempDir = '';
let workCalcs = '';

function runCso(args: string[]) {
  return spawnSync(process.execPath, [cli, ...args], {
    cwd: tempDir,
    encoding: 'utf8',
    env: { ...process.env, PYTHON: python },
    maxBuffer: 64 * 1024 * 1024,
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
  tempDir = mkdtempSync(join(tmpdir(), 'cso-en1993-detailing-fire-'));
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

describe('EN 1993 unified gross properties, critical temperature, and profile detailing & fire sheets', () => {
  test('all 13 new modules are registered cleanly in library/reports.json', () => {
    const manifest = ReportManifestSchema.parse(
      JSON.parse(readFileSync(reportsManifestPath, 'utf8')),
    );
    const byId = new Map(manifest.map((entry) => [entry.id, entry]));

    const critEntry = byId.get(SHARED_CRITICAL_TEMP.id);
    expect(critEntry).toBeDefined();
    expect(critEntry?.source).toBe(
      `calculations/${SHARED_CRITICAL_TEMP.source}`,
    );
    expect(critEntry?.kind).toBe('shared');
    expect(critEntry?.group).toBe('Shared · EN 1993');
    expect(critEntry?.projectRoot).toBe('calculations');

    for (const mod of DETAILING_FIRE_MODULES) {
      const entry = byId.get(mod.id);
      expect(entry, `Missing reports.json entry for ${mod.id}`).toBeDefined();
      expect(entry?.source).toBe(`calculations/${mod.source}`);
      expect(entry?.function).toBe('calculate');
      expect(entry?.kind).toBe('report');
      expect(entry?.group).toBe('EN 1993 · Detailing & Fire');
      expect(entry?.projectRoot).toBe('calculations');
      expect(entry?.standards).toContain('EN 1993-1-2');
    }
  });

  test('bindings check, strict lint on all new and touched modules, and HTML layout checks pass', () => {
    const bindingsCheck = runCso(['bindings', workCalcs, '--check']);
    expect(bindingsCheck.status, bindingsCheck.stderr).toBe(0);

    const lintTargets = [
      SHARED_CRITICAL_TEMP.source,
      'standards/en1993/gen1/cen/clauses/fire/section_factor.cso.py',
      ...DETAILING_FIRE_MODULES.map((mod) => mod.source),
      ...PROPERTIES_MODULES,
    ];
    for (const relSource of lintTargets) {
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
    }

    const layoutTargets = [
      SHARED_CRITICAL_TEMP.source,
      ...DETAILING_FIRE_MODULES.map((mod) => mod.source),
    ];
    for (const relSource of layoutTargets) {
      const sourcePath = join(workCalcs, relSource);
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

  test('multi-branch cso verify passes across critical_temperature and all 12 detailing_fire modules', () => {
    const cases: {
      label: string;
      source: string;
      inputs?: Record<string, number>;
    }[] = [
      {
        label: 'critical_temperature default I-section',
        source: SHARED_CRITICAL_TEMP.source,
      },
      {
        label: 'critical_temperature low mu_0 non-I convex',
        source: SHARED_CRITICAL_TEMP.source,
        inputs: {
          utilization_degree: 0.013,
          profile_section_factor: 150,
          box_section_factor: 190,
          shadow_section_type: 2,
        },
      },
      {
        label: 'critical_temperature upper mu_0 = 1.0',
        source: SHARED_CRITICAL_TEMP.source,
        inputs: { utilization_degree: 1.0 },
      },
      ...DETAILING_FIRE_MODULES.flatMap((mod) => [
        {
          label: `${mod.profile} 4-sided profile`,
          source: mod.source,
          inputs: { exposure_sides: 4, protection_type: 1 },
        },
        {
          label: `${mod.profile} 3-sided profile`,
          source: mod.source,
          inputs: { exposure_sides: 3, protection_type: 1 },
        },
        {
          label: `${mod.profile} 3-sided box`,
          source: mod.source,
          inputs: { exposure_sides: 3, protection_type: 2 },
        },
      ]),
      {
        label: 'back_to_back_equal_angles touching s=0 4-sided profile',
        source:
          'standards/en1993/gen1/cen/assemblies/back_to_back_equal_angles/detailing_fire.cso.py',
        inputs: { angle_spacing: 0.0, exposure_sides: 4, protection_type: 1 },
      },
      {
        label: 'back_to_back_unequal_angles touching s=0 3-sided profile',
        source:
          'standards/en1993/gen1/cen/assemblies/back_to_back_unequal_angles/detailing_fire.cso.py',
        inputs: { angle_spacing: 0.0, exposure_sides: 3, protection_type: 1 },
      },
    ];

    for (const tc of cases) {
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

  test('non-duplicative physics, surface-area, detailing, and symmetry invariants hold across all 12 profiles', () => {
    const invariantScript = `
import math
import sys

sys.path.insert(0, ${JSON.stringify(workCalcs)})

from _cso_bindings.standards.en1993.gen1.cen.clauses.fire.critical_temperature import calculate as crit_temp
from _cso_bindings.standards.en1993.gen1.cen.assemblies.hot_rolled_i.properties import calculate as prop_hot_i
from _cso_bindings.standards.en1993.gen1.cen.assemblies.welded_i.properties import calculate as prop_welded_i
from _cso_bindings.standards.en1993.gen1.cen.assemblies.pfc.properties import calculate as prop_pfc
from _cso_bindings.standards.en1993.gen1.cen.assemblies.tee_split_from_i.properties import calculate as prop_tee
from _cso_bindings.standards.en1993.gen1.cen.assemblies.chs.properties import calculate as prop_chs
from _cso_bindings.standards.en1993.gen1.cen.assemblies.shs.properties import calculate as prop_shs
from _cso_bindings.standards.en1993.gen1.cen.assemblies.rhs.properties import calculate as prop_rhs
from _cso_bindings.standards.en1993.gen1.cen.assemblies.ehs.properties import calculate as prop_ehs
from _cso_bindings.standards.en1993.gen1.cen.assemblies.equal_leg_angle.properties import calculate as prop_eq_l
from _cso_bindings.standards.en1993.gen1.cen.assemblies.unequal_angle.properties import calculate as prop_uneq_l
from _cso_bindings.standards.en1993.gen1.cen.assemblies.back_to_back_equal_angles.properties import calculate as prop_b2b_eq
from _cso_bindings.standards.en1993.gen1.cen.assemblies.back_to_back_equal_angles.compression import calculate as comp_b2b_eq
from _cso_bindings.standards.en1993.gen1.cen.assemblies.back_to_back_unequal_angles.properties import calculate as prop_b2b_uneq

from _cso_bindings.standards.en1993.gen1.cen.assemblies.hot_rolled_i.detailing_fire import calculate as df_hot_i
from _cso_bindings.standards.en1993.gen1.cen.assemblies.welded_i.detailing_fire import calculate as df_welded_i
from _cso_bindings.standards.en1993.gen1.cen.assemblies.pfc.detailing_fire import calculate as df_pfc
from _cso_bindings.standards.en1993.gen1.cen.assemblies.tee_split_from_i.detailing_fire import calculate as df_tee
from _cso_bindings.standards.en1993.gen1.cen.assemblies.chs.detailing_fire import calculate as df_chs
from _cso_bindings.standards.en1993.gen1.cen.assemblies.shs.detailing_fire import calculate as df_shs
from _cso_bindings.standards.en1993.gen1.cen.assemblies.rhs.detailing_fire import calculate as df_rhs
from _cso_bindings.standards.en1993.gen1.cen.assemblies.ehs.detailing_fire import calculate as df_ehs
from _cso_bindings.standards.en1993.gen1.cen.assemblies.equal_leg_angle.detailing_fire import calculate as df_eq_l
from _cso_bindings.standards.en1993.gen1.cen.assemblies.unequal_angle.detailing_fire import calculate as df_uneq_l
from _cso_bindings.standards.en1993.gen1.cen.assemblies.back_to_back_equal_angles.detailing_fire import calculate as df_b2b_eq
from _cso_bindings.standards.en1993.gen1.cen.assemblies.back_to_back_unequal_angles.detailing_fire import calculate as df_b2b_uneq

# 1. All 12 gross properties modules export surface_area_per_metre and surface_area_per_tonne = 1000 * A_m / m_L
all_props = [
    prop_hot_i(), prop_welded_i(), prop_pfc(), prop_tee(),
    prop_chs(), prop_shs(), prop_rhs(), prop_ehs(),
    prop_eq_l(), prop_uneq_l(), prop_b2b_eq(), prop_b2b_uneq(),
]
for p in all_props:
    assert p["surface_area_per_metre"] > 0.0
    assert p["surface_area_per_tonne"] > 0.0
    assert math.isclose(
        p["surface_area_per_tonne"],
        1000.0 * p["surface_area_per_metre"] / p["mass_per_metre"],
        rel_tol=1e-12,
    )

# 2. back_to_back_equal_angles exports torsional_constant consistent with equal_leg_angle, compression, and b2b_unequal
p_eq = prop_eq_l(side_length=100.0, thickness=10.0, root_radius=12.0, toe_radius=6.0)
p_2l_eq = prop_b2b_eq(side_length=100.0, thickness=10.0, root_radius=12.0, toe_radius=6.0, angle_spacing=10.0)
p_2l_uneq = prop_b2b_uneq(long_leg=100.0, short_leg=100.0, thickness=10.0, root_radius=12.0, toe_radius=6.0, angle_spacing=10.0, angle_orientation=1)
c_2l_eq = comp_b2b_eq(side_length=100.0, thickness=10.0, root_radius=12.0, toe_radius=6.0, angle_spacing=10.0)
assert math.isclose(p_2l_eq["torsional_constant"], 2.0 * p_eq["torsional_constant"], rel_tol=1e-12)
assert math.isclose(p_2l_eq["torsional_constant"], p_2l_uneq["torsional_constant"], rel_tol=1e-12)
assert math.isclose(p_2l_eq["torsional_constant"], c_2l_eq["pair_torsional_constant"], rel_tol=1e-12)
assert math.isclose(p_2l_eq["surface_area_per_metre"], 2.0 * p_eq["surface_area_per_metre"], rel_tol=1e-12)
assert math.isclose(p_2l_eq["surface_area_per_tonne"], p_eq["surface_area_per_tonne"], rel_tol=1e-12)

# 3. Critical temperature monotonic decrease with mu_0 and Table 3.1 verification tracking
prev_temp = float("inf")
for mu in (0.013, 0.1, 0.25, 0.4, 0.5, 0.6, 0.75, 0.9, 1.0):
    res = crit_temp(utilization_degree=mu)
    theta = res["critical_temperature"]
    assert 20.0 <= theta <= 1200.0
    assert theta < prev_temp
    prev_temp = theta
    assert 0.0 < res["yield_reduction_at_critical"] <= 1.0
    assert abs(res["yield_reduction_at_critical"] - mu) < 0.05

# 4. All 12 detailing_fire modules satisfy 3-sided <= 4-sided (strict < on flat-topped, == on curved CHS/EHS), canonical mode consistency, and shadow bounds
reentrant_fns = [df_hot_i, df_welded_i, df_pfc, df_b2b_eq, df_b2b_uneq]
curved_hollow_fns = [df_chs, df_ehs]
flat_hollow_fns = [df_shs, df_rhs]
convex_hollow_fns = curved_hollow_fns + flat_hollow_fns
other_open_fns = [df_tee, df_eq_l, df_uneq_l]

for fn in reentrant_fns + convex_hollow_fns + other_open_fns:
    r4p = fn(exposure_sides=4, protection_type=1)
    r3p = fn(exposure_sides=3, protection_type=1)
    r4b = fn(exposure_sides=4, protection_type=2)
    r3b = fn(exposure_sides=3, protection_type=2)
    if fn in curved_hollow_fns:
        assert math.isclose(r4p["section_factor_3_profile"], r4p["section_factor_4_profile"], rel_tol=1e-12)
    else:
        assert r4p["section_factor_3_profile"] < r4p["section_factor_4_profile"]
    assert r4p["section_factor_3_box"] < r4p["section_factor_4_box"]
    assert math.isclose(r4p["section_factor"], r4p["section_factor_4_profile"], rel_tol=1e-12)
    assert math.isclose(r3p["section_factor"], r3p["section_factor_3_profile"], rel_tol=1e-12)
    assert math.isclose(r4b["section_factor"], r4b["section_factor_4_box"], rel_tol=1e-12)
    assert math.isclose(r3b["section_factor"], r3b["section_factor_3_box"], rel_tol=1e-12)
    assert 0.0 < r4p["shadow_factor"] <= 1.0
    assert r4p["effective_section_factor"] <= r4p["profile_section_factor"] + 1e-12

for fn in reentrant_fns:
    r = fn(exposure_sides=4, protection_type=1)
    assert r["section_factor_4_box"] < r["section_factor_4_profile"]
    assert r["section_factor_3_box"] < r["section_factor_3_profile"]
    assert r["shadow_factor"] < 1.0

for fn in convex_hollow_fns:
    r = fn(exposure_sides=4, protection_type=1)
    assert math.isclose(r["shadow_factor"], 1.0, rel_tol=1e-12)

# 5. Detailing clearance sanity checks and cross-check regressions
hi = df_hot_i(section_depth=457.0, section_width=191.0, web_thickness=8.5, flange_thickness=12.7, root_radius=10.2)
assert hi["web_centre_clearance"] >= 8.5 / 2.0 + 2.0
assert hi["notch_depth"] >= 12.7 + 10.2
assert hi["notch_width"] >= 0.5 * (191.0 - 8.5) + max(hi["tolerance_width_allowance"] + 2.5, 10.0)

ub_457 = df_hot_i(section_depth=460.0, section_width=191.3, web_thickness=9.9, flange_thickness=16.0, root_radius=10.2)
assert ub_457["web_centre_clearance"] == 7
assert ub_457["notch_width"] == 102
assert ub_457["notch_depth"] == 28

uc_254 = df_hot_i(section_depth=254.1, section_width=254.6, web_thickness=8.6, flange_thickness=14.2, root_radius=12.7)
assert uc_254["web_centre_clearance"] == 7
assert uc_254["notch_width"] == 134
assert uc_254["notch_depth"] == 28

tee_ub_457 = df_tee(section_breadth=191.3, section_depth=230.0, web_thickness=9.9, flange_thickness=16.0, root_radius=10.2)
assert tee_ub_457["web_centre_clearance"] == 7
assert tee_ub_457["notch_width"] == 102
assert tee_ub_457["notch_depth"] == 28

# Extra-wide rolled H-section where EN 10034 rolling allowance + 2.5 mm exceeds the 10 mm floor
wide_uc = df_hot_i(section_depth=390.0, section_width=395.0, web_thickness=18.0, flange_thickness=30.0, root_radius=15.0)
assert math.isclose(wide_uc["tolerance_width_allowance"], 11.0, rel_tol=1e-12)
assert wide_uc["notch_width"] == 202

wi = df_welded_i(section_depth=600.0, section_width=250.0, web_thickness=10.0, flange_thickness=20.0, weld_throat=6.0)
assert wi["web_centre_clearance"] >= 10.0 / 2.0 + 2.0
assert wi["notch_depth"] >= 20.0 + math.sqrt(2.0) * 6.0

ch = df_pfc(section_depth=300.0, section_width=90.0, web_thickness=9.0, flange_thickness=15.5, root_radius=12.0)
assert ch["web_back_clearance"] >= 9.0 + 2.0
assert ch["notch_depth"] >= 15.5 + 12.0
assert ch["notch_width"] >= (90.0 - 9.0) + max(ch["width_tolerance"] + 4.0, 6.0)

pfc_230 = df_pfc(section_depth=230.0, section_width=90.0, web_thickness=7.5, flange_thickness=14.0, root_radius=12.0)
assert pfc_230["web_back_clearance"] == 10
assert pfc_230["notch_width"] == 90
assert pfc_230["web_back_clearance"] + pfc_230["notch_width"] == 100
assert pfc_230["notch_depth"] == 26

# 5b. Back-to-back angle touching (s_t = 0) and 3-sided steel perimeter regressions
p_2l_s0 = prop_b2b_eq(side_length=100.0, thickness=10.0, root_radius=12.0, toe_radius=6.0, angle_spacing=0.0)
assert math.isclose(p_2l_s0["surface_area_per_metre"], 0.5793982284793361, abs_tol=1e-4)
assert math.isclose(p_2l_s0["surface_area_per_tonne"], 1000.0 * p_2l_s0["surface_area_per_metre"] / p_2l_s0["mass_per_metre"], rel_tol=1e-12)

df_2l_s0_4 = df_b2b_eq(side_length=100.0, thickness=10.0, root_radius=12.0, toe_radius=6.0, angle_spacing=0.0, exposure_sides=4, protection_type=1)
df_2l_s0_3 = df_b2b_eq(side_length=100.0, thickness=10.0, root_radius=12.0, toe_radius=6.0, angle_spacing=0.0, exposure_sides=3, protection_type=1)
assert math.isclose(df_2l_s0_4["section_factor_4_profile"], 151.243267, abs_tol=0.01)
assert math.isclose(df_2l_s0_4["shadow_factor"], 1.0, rel_tol=1e-12)
assert math.isclose(df_2l_s0_3["section_factor_3_profile"], 99.03625, abs_tol=0.01)
assert math.isclose(df_2l_s0_3["section_factor"], df_2l_s0_3["section_factor_3_profile"], rel_tol=1e-12)

df_2l_s10_3 = df_b2b_eq(side_length=100.0, thickness=10.0, root_radius=12.0, toe_radius=6.0, angle_spacing=10.0, exposure_sides=3, protection_type=1)
df_2l_s20_3 = df_b2b_eq(side_length=100.0, thickness=10.0, root_radius=12.0, toe_radius=6.0, angle_spacing=20.0, exposure_sides=3, protection_type=1)
assert math.isclose(df_2l_s10_3["section_factor_3_profile"], 151.243267, abs_tol=0.01)
assert math.isclose(df_2l_s10_3["section_factor"], df_2l_s10_3["section_factor_3_profile"], rel_tol=1e-12)
assert math.isclose(df_2l_s10_3["section_factor_3_profile"], df_2l_s20_3["section_factor_3_profile"], rel_tol=1e-12)
assert math.isclose(df_2l_s10_3["shadow_factor"], df_2l_s10_3["section_factor_3_box"] / df_2l_s10_3["section_factor_3_profile"], rel_tol=1e-12)

df_2l_u_s0_o1 = df_b2b_uneq(long_leg=150.0, short_leg=90.0, thickness=10.0, root_radius=12.0, toe_radius=6.0, angle_spacing=0.0, angle_orientation=1, exposure_sides=3, protection_type=1)
df_2l_u_s0_o2 = df_b2b_uneq(long_leg=150.0, short_leg=90.0, thickness=10.0, root_radius=12.0, toe_radius=6.0, angle_spacing=0.0, angle_orientation=2, exposure_sides=3, protection_type=1)
df_2l_u_s10_o1 = df_b2b_uneq(long_leg=150.0, short_leg=90.0, thickness=10.0, root_radius=12.0, toe_radius=6.0, angle_spacing=10.0, angle_orientation=1, exposure_sides=3, protection_type=1)
df_1l_u = df_uneq_l(long_leg=150.0, short_leg=90.0, thickness=10.0, root_radius=12.0, toe_radius=6.0, exposure_sides=3, protection_type=1)
assert math.isclose(df_2l_u_s0_o2["surface_area_per_metre"] - df_2l_u_s0_o1["surface_area_per_metre"], 2.0 * (150.0 - 90.0) / 1000.0, rel_tol=1e-12)
assert math.isclose(df_2l_u_s10_o1["section_factor_3_profile"], df_1l_u["section_factor_3_profile"], rel_tol=1e-12)

# 5c. Hollow section 3-sided profile regressions (SHS/RHS deduct b_flat; CHS/EHS retain full perimeter)
shs_hf = df_shs(section_depth=150.0, wall_thickness=8.0, manufacturing_process=1, exposure_sides=3, protection_type=1)
shs_cf = df_shs(section_depth=150.0, wall_thickness=8.0, manufacturing_process=2, exposure_sides=3, protection_type=1)
assert math.isclose(shs_hf["section_factor_3_profile"], 101.311, abs_tol=0.01)
assert shs_hf["section_factor_3_profile"] >= shs_hf["section_factor_3_box"]
assert math.isclose(shs_cf["section_factor_3_profile"], 105.374, abs_tol=0.01)
assert shs_cf["section_factor_3_profile"] >= shs_cf["section_factor_3_box"]

rhs_hf = df_rhs(section_depth=200.0, section_width=100.0, wall_thickness=8.0, manufacturing_process=1, exposure_sides=3, protection_type=1)
rhs_cf = df_rhs(section_depth=200.0, section_width=100.0, wall_thickness=8.0, manufacturing_process=2, exposure_sides=3, protection_type=1)
assert math.isclose(rhs_hf["section_factor_3_profile"], 112.483, abs_tol=0.01)
assert rhs_hf["section_factor_3_profile"] >= rhs_hf["section_factor_3_box"]
assert math.isclose(rhs_cf["section_factor_3_profile"], 116.937, abs_tol=0.01)
assert rhs_cf["section_factor_3_profile"] >= rhs_cf["section_factor_3_box"]

chs_3p = df_chs(outside_diameter=168.3, wall_thickness=6.3, exposure_sides=3, protection_type=1)
assert math.isclose(chs_3p["section_factor_3_profile"], chs_3p["section_factor_4_profile"], rel_tol=1e-12)
assert math.isclose(chs_3p["section_factor"], chs_3p["section_factor_4_profile"], rel_tol=1e-12)
assert chs_3p["section_factor_3_box"] < chs_3p["section_factor_4_box"]

ehs_3p = df_ehs(major_outer_diameter=300.0, minor_outer_diameter=150.0, wall_thickness=8.0, exposure_sides=3, protection_type=1)
assert math.isclose(ehs_3p["section_factor_3_profile"], ehs_3p["section_factor_4_profile"], rel_tol=1e-12)
assert math.isclose(ehs_3p["section_factor"], ehs_3p["section_factor_4_profile"], rel_tol=1e-12)
assert ehs_3p["section_factor_3_box"] < ehs_3p["section_factor_4_box"]

# 6. Degenerate symmetry identities across detailing_fire
for sides in (3, 4):
    for prot in (1, 2):
        rhs_sq = df_rhs(section_depth=200.0, section_width=200.0, wall_thickness=10.0, manufacturing_process=1, exposure_sides=sides, protection_type=prot)
        shs_sq = df_shs(section_depth=200.0, wall_thickness=10.0, manufacturing_process=1, exposure_sides=sides, protection_type=prot)
        for key in ("surface_area_per_metre", "surface_area_per_tonne", "section_factor", "section_factor_4_profile", "section_factor_3_profile", "section_factor_4_box", "section_factor_3_box", "shadow_factor", "critical_temperature"):
            assert math.isclose(rhs_sq[key], shs_sq[key], rel_tol=1e-12)
        assert math.isclose(rhs_sq["flat_web_width"], shs_sq["flat_face_width"], rel_tol=1e-12)
        assert math.isclose(rhs_sq["flat_flange_width"], shs_sq["flat_face_width"], rel_tol=1e-12)

        ehs_circ = df_ehs(major_outer_diameter=200.0, minor_outer_diameter=200.0, wall_thickness=10.0, exposure_sides=sides, protection_type=prot)
        chs_circ = df_chs(outside_diameter=200.0, wall_thickness=10.0, exposure_sides=sides, protection_type=prot)
        for key in ("surface_area_per_metre", "surface_area_per_tonne", "section_factor", "section_factor_4_profile", "section_factor_3_profile", "section_factor_4_box", "section_factor_3_box", "shadow_factor", "critical_temperature"):
            assert math.isclose(ehs_circ[key], chs_circ[key], rel_tol=1e-12)
        assert math.isclose(ehs_circ["major_inside_diameter"], chs_circ["inside_diameter"], rel_tol=1e-12)
        assert math.isclose(ehs_circ["minor_inside_diameter"], chs_circ["inside_diameter"], rel_tol=1e-12)

        ua_eq = df_uneq_l(long_leg=100.0, short_leg=100.0, thickness=10.0, root_radius=12.0, toe_radius=6.0, exposure_sides=sides, protection_type=prot)
        ea_eq = df_eq_l(side_length=100.0, thickness=10.0, root_radius=12.0, toe_radius=6.0, exposure_sides=sides, protection_type=prot)
        for key in ("surface_area_per_metre", "surface_area_per_tonne", "minimum_backmark_clearance", "section_factor", "section_factor_4_profile", "section_factor_3_profile", "section_factor_4_box", "section_factor_3_box", "shadow_factor", "critical_temperature"):
            assert math.isclose(ua_eq[key], ea_eq[key], rel_tol=1e-12)
        assert math.isclose(ua_eq["flat_long_leg_width"], ea_eq["flat_leg_width"], rel_tol=1e-12)
        assert math.isclose(ua_eq["flat_short_leg_width"], ea_eq["flat_leg_width"], rel_tol=1e-12)

        for orient in (1, 2):
            for spacing in (0.0, 10.0):
                b2b_ua = df_b2b_uneq(long_leg=100.0, short_leg=100.0, thickness=10.0, root_radius=12.0, toe_radius=6.0, angle_spacing=spacing, angle_orientation=orient, exposure_sides=sides, protection_type=prot)
                b2b_ea = df_b2b_eq(side_length=100.0, thickness=10.0, root_radius=12.0, toe_radius=6.0, angle_spacing=spacing, exposure_sides=sides, protection_type=prot)
                for key in ("surface_area_per_metre", "surface_area_per_tonne", "stem_thickness_overall", "maximum_stem_envelope", "minimum_backmark_clearance", "section_factor", "section_factor_4_profile", "section_factor_3_profile", "section_factor_4_box", "section_factor_3_box", "shadow_factor", "critical_temperature"):
                    assert math.isclose(b2b_ua[key], b2b_ea[key], rel_tol=1e-12)
`;

    const res = spawnSync(python, ['-c', invariantScript], {
      cwd: tempDir,
      encoding: 'utf8',
    });
    expect(res.status, `${res.stdout}\n${res.stderr}`).toBe(0);
  }, 60_000);
});

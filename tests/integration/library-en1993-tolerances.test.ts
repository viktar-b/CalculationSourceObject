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

const TOLERANCE_MODULES = [
  {
    id: 'en1993-tolerances-en10034-ih',
    source: 'standards/en1993/gen1/cen/clauses/tolerances/en10034_i_h.cso.py',
    standard: 'EN 10034:1993',
  },
  {
    id: 'en1993-tolerances-en10279-channels',
    source:
      'standards/en1993/gen1/cen/clauses/tolerances/en10279_channels.cso.py',
    standard: 'EN 10279:2000',
  },
  {
    id: 'en1993-tolerances-en10056-angles',
    source:
      'standards/en1993/gen1/cen/clauses/tolerances/en10056_angles.cso.py',
    standard: 'EN 10056-2:1993',
  },
  {
    id: 'en1993-tolerances-en10210-hollow',
    source:
      'standards/en1993/gen1/cen/clauses/tolerances/en10210_hot_finished_hollow.cso.py',
    standard: 'EN 10210-2',
  },
  {
    id: 'en1993-tolerances-en10219-hollow',
    source:
      'standards/en1993/gen1/cen/clauses/tolerances/en10219_cold_formed_hollow.cso.py',
    standard: 'EN 10219-2',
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
    ...inputArgs,
    '--format',
    'json',
  ]);
  const parsed = CommandReportSchema.parse(JSON.parse(res.stdout));
  return { status: res.status, stderr: res.stderr, parsed };
}

beforeAll(() => {
  tempDir = mkdtempSync(join(tmpdir(), 'cso-en1993-tolerances-'));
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

describe('standards/en1993/gen1/cen/clauses/tolerances catalog, compile-first, and boundary transition checks', () => {
  test('all five EN 1993 rolling tolerance modules are registered in library/reports.json as Shared · EN 1993', () => {
    const manifest = ReportManifestSchema.parse(
      JSON.parse(readFileSync(reportsManifestPath, 'utf8')),
    );
    const byId = new Map(manifest.map((entry) => [entry.id, entry]));

    for (const mod of TOLERANCE_MODULES) {
      const entry = byId.get(mod.id);
      expect(entry, `Missing reports.json entry for ${mod.id}`).toBeDefined();
      expect(entry?.source).toBe(`calculations/${mod.source}`);
      expect(entry?.function).toBe('calculate');
      expect(entry?.kind).toBe('shared');
      expect(entry?.group).toBe('Shared · EN 1993');
      expect(entry?.standards).toContain(mod.standard);
      expect(entry?.tags).toContain('tolerances');
    }
  });

  test('bindings check, strict lint, and HTML layout checks pass for all five tolerance modules', () => {
    const bindingsCheck = runCso(['bindings', workCalcs, '--check']);
    expect(bindingsCheck.status, bindingsCheck.stderr).toBe(0);

    for (const mod of TOLERANCE_MODULES) {
      const sourcePath = join(workCalcs, mod.source);
      const lint = runCso(['lint', sourcePath, '--strict', '--json']);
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

      const outHtml = join(
        tempDir,
        `${mod.source.replaceAll('/', '_').replace('.cso.py', '.html')}`,
      );
      const html = runCso([
        'html',
        sourcePath,
        '--function',
        'calculate',
        '--out',
        outHtml,
        '--check-layout',
        '--no-evidence',
        '--format',
        'json',
      ]);
      expect(html.status, `${mod.source}: ${html.stdout}\n${html.stderr}`).toBe(
        0,
      );
      const report = CommandReportSchema.parse(JSON.parse(html.stdout));
      expect(report.ok, mod.source).toBe(true);
      expect(report.checks.rendering.status, mod.source).toBe('passed');
    }
  }, 120_000);

  test('multi-branch cso verify passes across representative tiers and profile modes', () => {
    const validCases: {
      label: string;
      source: string;
      inputs?: Record<string, number>;
    }[] = [
      {
        label: 'EN 10034 default UB',
        source:
          'standards/en1993/gen1/cen/clauses/tolerances/en10034_i_h.cso.py',
      },
      {
        label: 'EN 10034 heavy wide flange (t_f >= 40, b > 325)',
        source:
          'standards/en1993/gen1/cen/clauses/tolerances/en10034_i_h.cso.py',
        inputs: {
          section_depth: 914,
          section_width: 420,
          web_thickness: 62,
          flange_thickness: 62,
        },
      },
      {
        label: 'EN 10279 small channel (h <= 65, 6% mass)',
        source:
          'standards/en1993/gen1/cen/clauses/tolerances/en10279_channels.cso.py',
        inputs: {
          section_depth: 60,
          section_width: 40,
          web_thickness: 6,
          flange_thickness: 7,
        },
      },
      {
        label: 'EN 10279 large channel (h > 400, b > 125)',
        source:
          'standards/en1993/gen1/cen/clauses/tolerances/en10279_channels.cso.py',
        inputs: {
          section_depth: 430,
          section_width: 140,
          web_thickness: 16,
          flange_thickness: 19,
        },
      },
      {
        label: 'EN 10056-2 thin small angle (t <= 4 -> 6% mass)',
        source:
          'standards/en1993/gen1/cen/clauses/tolerances/en10056_angles.cso.py',
        inputs: { leg_depth: 40, leg_width: 40, leg_thickness: 3.5 },
      },
      {
        label: 'EN 10056-2 large unequal angle (a > 200)',
        source:
          'standards/en1993/gen1/cen/clauses/tolerances/en10056_angles.cso.py',
        inputs: { leg_depth: 250, leg_width: 150, leg_thickness: 18 },
      },
      {
        label: 'EN 10210-2 CHS',
        source:
          'standards/en1993/gen1/cen/clauses/tolerances/en10210_hot_finished_hollow.cso.py',
        inputs: {
          profile_shape: 1,
          outside_depth: 219.1,
          outside_width: 219.1,
          wall_thickness: 10,
        },
      },
      {
        label: 'EN 10210-2 SHS/RHS default',
        source:
          'standards/en1993/gen1/cen/clauses/tolerances/en10210_hot_finished_hollow.cso.py',
      },
      {
        label: 'EN 10210-2 large SHS 1200x1200 (uncapped ±1% outside dims)',
        source:
          'standards/en1993/gen1/cen/clauses/tolerances/en10210_hot_finished_hollow.cso.py',
        inputs: {
          profile_shape: 2,
          outside_depth: 1200,
          outside_width: 1200,
          wall_thickness: 20,
        },
      },
      {
        label: 'EN 10210-2 slender CHS D/t > 100',
        source:
          'standards/en1993/gen1/cen/clauses/tolerances/en10210_hot_finished_hollow.cso.py',
        inputs: {
          profile_shape: 1,
          outside_depth: 1200,
          outside_width: 1200,
          wall_thickness: 10,
        },
      },
      {
        label: 'EN 10210-2 EHS H < 250',
        source:
          'standards/en1993/gen1/cen/clauses/tolerances/en10210_hot_finished_hollow.cso.py',
        inputs: {
          profile_shape: 3,
          outside_depth: 200,
          outside_width: 100,
          wall_thickness: 8,
        },
      },
      {
        label: 'EN 10219-2 CHS D > 406.4',
        source:
          'standards/en1993/gen1/cen/clauses/tolerances/en10219_cold_formed_hollow.cso.py',
        inputs: {
          profile_shape: 1,
          outside_depth: 508,
          outside_width: 508,
          wall_thickness: 12,
        },
      },
      {
        label: 'EN 10219-2 slender CHS D/t > 100',
        source:
          'standards/en1993/gen1/cen/clauses/tolerances/en10219_cold_formed_hollow.cso.py',
        inputs: {
          profile_shape: 1,
          outside_depth: 1200,
          outside_width: 1200,
          wall_thickness: 10,
        },
      },
      {
        label: 'EN 10219-2 RHS H > 200',
        source:
          'standards/en1993/gen1/cen/clauses/tolerances/en10219_cold_formed_hollow.cso.py',
        inputs: {
          profile_shape: 2,
          outside_depth: 300,
          outside_width: 200,
          wall_thickness: 12.5,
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

  test('EN tolerance boundary transitions and physics invariants hold across all five standards', () => {
    const boundaryScript = `
import math
import sys

sys.path.insert(0, ${JSON.stringify(workCalcs)})

from _cso_bindings.standards.en1993.gen1.cen.clauses.tolerances.en10034_i_h import calculate as en10034
from _cso_bindings.standards.en1993.gen1.cen.clauses.tolerances.en10279_channels import calculate as en10279
from _cso_bindings.standards.en1993.gen1.cen.clauses.tolerances.en10056_angles import calculate as en10056
from _cso_bindings.standards.en1993.gen1.cen.clauses.tolerances.en10210_hot_finished_hollow import calculate as en10210
from _cso_bindings.standards.en1993.gen1.cen.clauses.tolerances.en10219_cold_formed_hollow import calculate as en10219

# 1. EN 10034 boundary transitions
# Depth h transitions at 180, 400, 700 and straightness transitions at 180, 360
assert en10034(section_depth=180.0)["depth_tolerance_plus"] < en10034(section_depth=180.1)["depth_tolerance_plus"]
assert en10034(section_depth=400.0)["depth_tolerance_plus"] < en10034(section_depth=400.1)["depth_tolerance_plus"]
assert en10034(section_depth=400.0)["depth_tolerance_minus"] < en10034(section_depth=400.1)["depth_tolerance_minus"]
assert en10034(section_depth=700.0)["depth_tolerance_minus"] < en10034(section_depth=700.1)["depth_tolerance_minus"]
assert en10034(section_depth=180.0)["straightness_ratio"] > en10034(section_depth=180.1)["straightness_ratio"]
assert en10034(section_depth=360.0)["straightness_ratio"] > en10034(section_depth=360.1)["straightness_ratio"]

# Flange width b transitions at 110, 210, 325 and out-of-squareness cap at b = 325
assert en10034(section_width=110.0)["width_tolerance_minus"] < en10034(section_width=110.1)["width_tolerance_minus"]
assert en10034(section_width=210.0)["width_tolerance_minus"] < en10034(section_width=210.1)["width_tolerance_minus"]
assert en10034(section_width=325.0)["width_tolerance_minus"] < en10034(section_width=325.1)["width_tolerance_minus"]
assert en10034(section_width=325.0)["width_tolerance_plus"] < en10034(section_width=325.1)["width_tolerance_plus"]
assert en10034(section_width=110.0)["out_of_squareness"] < en10034(section_width=150.0)["out_of_squareness"]
assert math.isclose(
    en10034(section_width=325.0)["out_of_squareness"],
    en10034(section_width=500.0)["out_of_squareness"],
    rel_tol=1e-12,
)

# Web off-centre step at t_f = 40 and b = 110 / 325
assert en10034(section_width=110.0, flange_thickness=20.0)["web_off_centre"] < en10034(section_width=110.1, flange_thickness=20.0)["web_off_centre"]
assert en10034(section_width=325.0, flange_thickness=20.0)["web_off_centre"] < en10034(section_width=325.1, flange_thickness=20.0)["web_off_centre"]
assert en10034(section_width=250.0, flange_thickness=39.9)["web_off_centre"] < en10034(section_width=250.0, flange_thickness=40.0)["web_off_centre"]
assert en10034(section_width=350.0, flange_thickness=39.9)["web_off_centre"] < en10034(section_width=350.0, flange_thickness=40.0)["web_off_centre"]

# Web thickness step transitions at 7, 10, 20, 40, 60
for cutoff in (7.0, 10.0, 20.0, 40.0, 60.0):
    below = en10034(section_width=200.0, web_thickness=cutoff - 0.1)["web_thickness_tolerance"]
    at_val = en10034(section_width=200.0, web_thickness=cutoff)["web_thickness_tolerance"]
    assert below < at_val

# Flange thickness minus step transitions at 6.5, 10, 20, 30, 40, 60
for cutoff in (6.5, 10.0, 20.0, 30.0, 40.0, 60.0):
    below = en10034(section_depth=400.0, section_width=300.0, flange_thickness=cutoff - 0.1)["flange_thickness_tolerance_minus"]
    at_val = en10034(section_depth=400.0, section_width=300.0, flange_thickness=cutoff)["flange_thickness_tolerance_minus"]
    assert below < at_val

# 2. EN 10279 channel boundary transitions and cross-check regressions
for cutoff in (65.0, 200.0, 400.0):
    assert en10279(section_depth=cutoff)["depth_tolerance"] < en10279(section_depth=cutoff + 0.1)["depth_tolerance"]
for cutoff in (50.0, 100.0, 125.0):
    assert en10279(section_width=cutoff)["width_tolerance"] < en10279(section_width=cutoff + 0.1)["width_tolerance"]
# Wide channel flange width tolerance per EN 10279:2000 Tables 1 & 2: ±2.5 (100 < b <= 125), ±3.0 (b > 125)
assert math.isclose(en10279(section_depth=300.0, section_width=110.0, web_thickness=10.0, flange_thickness=16.0)["width_tolerance"], 2.5, rel_tol=1e-12)
assert math.isclose(en10279(section_depth=430.0, section_width=140.0, web_thickness=15.0, flange_thickness=19.0)["width_tolerance"], 3.0, rel_tol=1e-12)
# Web thickness half-open cutoffs per EN 10279:2000 Table 1: s < 10 -> ±0.5, 10 <= s < 15 -> ±0.7, s >= 15 -> ±1.0
for cutoff in (10.0, 15.0):
    assert en10279(section_width=80.0, web_thickness=cutoff - 0.1)["web_thickness_tolerance"] < en10279(section_width=80.0, web_thickness=cutoff)["web_thickness_tolerance"]
    assert en10279(section_depth=120.0, flange_thickness=cutoff)["flange_thickness_tolerance_minus"] < en10279(section_depth=120.0, flange_thickness=cutoff + 0.1)["flange_thickness_tolerance_minus"]
assert math.isclose(en10279(section_width=80.0, web_thickness=9.9)["web_thickness_tolerance"], 0.5, rel_tol=1e-12)
assert math.isclose(en10279(section_width=80.0, web_thickness=10.0)["web_thickness_tolerance"], 0.7, rel_tol=1e-12)
assert math.isclose(en10279(section_width=80.0, web_thickness=14.9)["web_thickness_tolerance"], 0.7, rel_tol=1e-12)
assert math.isclose(en10279(section_width=80.0, web_thickness=15.0)["web_thickness_tolerance"], 1.0, rel_tol=1e-12)
assert en10279(section_width=100.0)["out_of_squareness"] < en10279(section_width=100.1)["out_of_squareness"]
assert en10279(section_depth=125.0)["mass_tolerance_percent"] > en10279(section_depth=125.1)["mass_tolerance_percent"]
for cutoff in (150.0, 300.0):
    assert en10279(section_depth=cutoff)["straightness_major_ratio"] > en10279(section_depth=cutoff + 0.1)["straightness_major_ratio"]
    assert en10279(section_depth=cutoff)["straightness_minor_ratio"] > en10279(section_depth=cutoff + 0.1)["straightness_minor_ratio"]

# 3. EN 10056-2 angle boundary transitions
for cutoff in (50.0, 100.0, 150.0, 200.0):
    assert en10056(leg_depth=cutoff, leg_width=cutoff)["leg_length_tolerance_plus"] < en10056(leg_depth=cutoff + 0.1, leg_width=cutoff + 0.1)["leg_length_tolerance_plus"]
for cutoff in (5.0, 10.0, 15.0):
    assert en10056(leg_depth=100.0, leg_width=100.0, leg_thickness=cutoff)["thickness_tolerance"] < en10056(leg_depth=100.0, leg_width=100.0, leg_thickness=cutoff + 0.1)["thickness_tolerance"]
for cutoff in (100.0, 150.0, 200.0):
    assert en10056(leg_depth=cutoff, leg_width=cutoff)["out_of_squareness"] < en10056(leg_depth=cutoff + 0.1, leg_width=cutoff + 0.1)["out_of_squareness"]
for cutoff in (150.0, 200.0):
    assert en10056(leg_depth=cutoff, leg_width=cutoff)["straightness_ratio"] > en10056(leg_depth=cutoff + 0.1, leg_width=cutoff + 0.1)["straightness_ratio"]
assert en10056(leg_depth=60.0, leg_width=60.0, leg_thickness=4.0)["mass_tolerance_percent"] > en10056(leg_depth=60.0, leg_width=60.0, leg_thickness=4.1)["mass_tolerance_percent"]
assert en10056(leg_depth=150.0, leg_width=150.0)["local_straightness_tolerance"] > en10056(leg_depth=150.1, leg_width=150.1)["local_straightness_tolerance"]

# 4. EN 10210-2 hot-finished hollow section boundary transitions and cross-check regressions
# Clamping at 0.5 mm floor (dim <= 50) and 10 mm cap ONLY for CHS (dim >= 1000)
assert math.isclose(
    en10210(profile_shape=1, outside_depth=30.0, outside_width=30.0, wall_thickness=3.0)["major_dimension_tolerance"],
    en10210(profile_shape=1, outside_depth=50.0, outside_width=50.0, wall_thickness=3.0)["major_dimension_tolerance"],
    rel_tol=1e-12,
)
assert en10210(profile_shape=1, outside_depth=50.0, outside_width=50.0, wall_thickness=3.0)["major_dimension_tolerance"] < en10210(profile_shape=1, outside_depth=60.0, outside_width=60.0, wall_thickness=3.0)["major_dimension_tolerance"]
chs_1200 = en10210(profile_shape=1, outside_depth=1200.0, outside_width=1200.0, wall_thickness=20.0)
assert math.isclose(chs_1200["major_dimension_tolerance"], 10.0, rel_tol=1e-12)
assert math.isclose(
    en10210(profile_shape=1, outside_depth=1000.0, outside_width=1000.0, wall_thickness=20.0)["major_dimension_tolerance"],
    en10210(profile_shape=1, outside_depth=1400.0, outside_width=1400.0, wall_thickness=20.0)["major_dimension_tolerance"],
    rel_tol=1e-12,
)
# Large SHS/RHS/EHS outside dimensions are NOT capped at 10 mm (SHS 1200x1200 -> ±12.0 mm)
shs_1200 = en10210(profile_shape=2, outside_depth=1200.0, outside_width=1200.0, wall_thickness=20.0)
assert math.isclose(shs_1200["major_dimension_tolerance"], 12.0, rel_tol=1e-12)
assert math.isclose(shs_1200["minor_dimension_tolerance"], 12.0, rel_tol=1e-12)
ehs_1200 = en10210(profile_shape=3, outside_depth=1200.0, outside_width=600.0, wall_thickness=20.0)
assert math.isclose(ehs_1200["major_dimension_tolerance"], 12.0, rel_tol=1e-12)
assert math.isclose(ehs_1200["minor_dimension_tolerance"], 6.0, rel_tol=1e-12)
# EHS H < 250 mm doubles BOTH outside dimensions and twist per EN 10210-2 Table 2 footnote a
ehs_200 = en10210(profile_shape=3, outside_depth=200.0, outside_width=100.0, wall_thickness=8.0, member_length=6000.0)
assert math.isclose(ehs_200["major_dimension_tolerance"], 4.0, rel_tol=1e-12)
assert math.isclose(ehs_200["minor_dimension_tolerance"], 2.0, rel_tol=1e-12)
assert math.isclose(ehs_200["twist_tolerance"], 10.0, rel_tol=1e-12)
ehs_below = en10210(profile_shape=3, outside_depth=249.0, outside_width=120.0, wall_thickness=8.0, member_length=6000.0)
ehs_at = en10210(profile_shape=3, outside_depth=250.0, outside_width=120.0, wall_thickness=8.0, member_length=6000.0)
assert ehs_below["major_dimension_tolerance"] > ehs_at["major_dimension_tolerance"]
assert ehs_below["minor_dimension_tolerance"] > ehs_at["minor_dimension_tolerance"]
assert math.isclose(ehs_below["twist_tolerance"], 10.0, rel_tol=1e-12)
assert math.isclose(ehs_at["twist_tolerance"], 5.0, rel_tol=1e-12)
# Shape applicability flags
chs = en10210(profile_shape=1, outside_depth=200.0, outside_width=200.0, wall_thickness=8.0)
rhs = en10210(profile_shape=2, outside_depth=200.0, outside_width=100.0, wall_thickness=8.0)
ehs = en10210(profile_shape=3, outside_depth=300.0, outside_width=150.0, wall_thickness=8.0)
assert chs["out_of_roundness_percent"] > 0.0 and chs["twist_tolerance"] == 0.0 and chs["corner_radius_max"] == 0.0
assert rhs["corner_radius_max"] > 0.0 and rhs["concavity_convexity_tolerance"] > 0.0 and rhs["squareness_tolerance"] > 0.0 and rhs["twist_tolerance"] > 0.0 and rhs["out_of_roundness_percent"] == 0.0
assert ehs["twist_tolerance"] > 0.0 and ehs["corner_radius_max"] == 0.0 and ehs["squareness_tolerance"] == 0.0

# 5. EN 10219-2 cold-formed hollow section boundary transitions
# SHS/RHS outside dimension step transitions at 100 and 200
assert en10219(profile_shape=2, outside_depth=99.0, outside_width=80.0, wall_thickness=5.0)["major_dimension_ratio"] > en10219(profile_shape=2, outside_depth=100.0, outside_width=80.0, wall_thickness=5.0)["major_dimension_ratio"]
assert en10219(profile_shape=2, outside_depth=200.0, outside_width=100.0, wall_thickness=5.0)["major_dimension_ratio"] > en10219(profile_shape=2, outside_depth=200.1, outside_width=100.0, wall_thickness=5.0)["major_dimension_ratio"]
# Wall thickness transitions: t <= 5 vs t > 5 (fixed 0.5 mm), and CHS D > 406.4 mm
assert en10219(profile_shape=2, outside_depth=150.0, outside_width=100.0, wall_thickness=4.0)["thickness_tolerance"] < en10219(profile_shape=2, outside_depth=150.0, outside_width=100.0, wall_thickness=5.0)["thickness_tolerance"]
assert math.isclose(
    en10219(profile_shape=2, outside_depth=150.0, outside_width=100.0, wall_thickness=5.0)["thickness_tolerance"],
    en10219(profile_shape=2, outside_depth=150.0, outside_width=100.0, wall_thickness=12.0)["thickness_tolerance"],
    rel_tol=1e-12,
)
assert en10219(profile_shape=1, outside_depth=406.4, outside_width=406.4, wall_thickness=10.0)["thickness_tolerance"] < en10219(profile_shape=1, outside_depth=406.5, outside_width=406.5, wall_thickness=10.0)["thickness_tolerance"]
# External corner profile multiplier jumps at t = 6 and t = 10
c_t6 = en10219(profile_shape=2, outside_depth=150.0, outside_width=100.0, wall_thickness=6.0)
c_t6p1 = en10219(profile_shape=2, outside_depth=150.0, outside_width=100.0, wall_thickness=6.1)
assert c_t6p1["corner_profile_min"] / 6.1 > c_t6["corner_profile_min"] / 6.0
assert c_t6p1["corner_profile_max"] / 6.1 > c_t6["corner_profile_max"] / 6.0
c_t10 = en10219(profile_shape=2, outside_depth=150.0, outside_width=100.0, wall_thickness=10.0)
c_t10p1 = en10219(profile_shape=2, outside_depth=150.0, outside_width=100.0, wall_thickness=10.1)
assert c_t10p1["corner_profile_min"] / 10.1 > c_t10["corner_profile_min"] / 10.0
assert c_t10p1["corner_profile_max"] / 10.1 > c_t10["corner_profile_max"] / 10.0
# Straightness ratio: SHS/RHS (0.15%) is tighter than CHS (0.20%)
assert en10219(profile_shape=2, outside_depth=200.0, outside_width=200.0, wall_thickness=8.0)["straightness_ratio"] < en10219(profile_shape=1, outside_depth=200.0, outside_width=200.0, wall_thickness=8.0)["straightness_ratio"]
`;

    const res = spawnSync(python, ['-c', boundaryScript], {
      cwd: tempDir,
      encoding: 'utf8',
    });
    expect(res.status, `${res.stdout}\n${res.stderr}`).toBe(0);
  }, 30_000);

  test('CHS out-of-roundness D/t <= 100 applicability is flagged in both hollow section modules', () => {
    function runExecuteApplicability(
      relSource: string,
      inputs: Record<string, number>,
    ) {
      const inputArgs = Object.entries(inputs).flatMap(([key, value]) => [
        '--input',
        `${key}=${value}`,
      ]);
      const res = spawnSync(
        python,
        [
          '-m',
          'cso_python',
          'execute',
          join(workCalcs, relSource),
          '--function',
          'calculate',
          ...inputArgs,
        ],
        {
          cwd: tempDir,
          encoding: 'utf8',
        },
      );
      expect(res.status, `${relSource}: ${res.stderr}`).toBe(0);
      const payload = JSON.parse(res.stdout) as {
        ok: boolean;
        execution: {
          applicabilityOutcomes?: {
            applicabilityId: string;
            value: boolean;
          }[];
        };
      };
      expect(payload.ok).toBe(true);
      const entry = payload.execution.applicabilityOutcomes?.find(
        (item) => item.applicabilityId === 'chs-out-of-roundness-slenderness',
      );
      expect(
        entry,
        `Missing applicability outcome for ${relSource}`,
      ).toBeDefined();
      return entry?.value;
    }

    for (const relSource of [
      'standards/en1993/gen1/cen/clauses/tolerances/en10210_hot_finished_hollow.cso.py',
      'standards/en1993/gen1/cen/clauses/tolerances/en10219_cold_formed_hollow.cso.py',
    ]) {
      expect(
        runExecuteApplicability(relSource, {
          profile_shape: 1,
          outside_depth: 1000,
          outside_width: 1000,
          wall_thickness: 10,
        }),
        `${relSource}: CHS D/t = 100 should be applicable`,
      ).toBe(true);
      expect(
        runExecuteApplicability(relSource, {
          profile_shape: 1,
          outside_depth: 1200,
          outside_width: 1200,
          wall_thickness: 10,
        }),
        `${relSource}: CHS D/t = 120 > 100 should be not applicable`,
      ).toBe(false);
      expect(
        runExecuteApplicability(relSource, {
          profile_shape: 2,
          outside_depth: 200,
          outside_width: 100,
          wall_thickness: 10,
        }),
        `${relSource}: RHS should mark CHS out-of-roundness not applicable`,
      ).toBe(false);
    }
  }, 60_000);
});

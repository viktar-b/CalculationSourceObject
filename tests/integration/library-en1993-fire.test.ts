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

const FIRE_MODULES = [
  'standards/en1993/gen1/cen/clauses/fire/section_factor.cso.py',
  'standards/en1993/gen1/cen/clauses/fire/temperature_reduction.cso.py',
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
  tempDir = mkdtempSync(join(tmpdir(), 'cso-en1993-fire-'));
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

describe('standards/en1993/gen1/cen/clauses/fire compile-first, guard, and invariant checks', () => {
  test('bindings check, strict lint, and html layout check pass for both fire modules', () => {
    const bindingsCheck = runCso(['bindings', workCalcs, '--check']);
    expect(bindingsCheck.status, bindingsCheck.stderr).toBe(0);

    for (const relSource of FIRE_MODULES) {
      const sourcePath = join(workCalcs, relSource);
      const lint = runCso(['lint', sourcePath, '--strict', '--json']);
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

      const outHtml = join(
        tempDir,
        `${relSource.replaceAll('/', '_').replace('.cso.py', '.html')}`,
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
      expect(html.status, `${relSource}: ${html.stdout}\n${html.stderr}`).toBe(
        0,
      );
      const report = CommandReportSchema.parse(JSON.parse(html.stdout));
      expect(report.ok, relSource).toBe(true);
      expect(report.checks.rendering.status, relSource).toBe('passed');
    }
  }, 60_000);

  test('multi-branch cso verify passes across exposure modes, protection types, and every Table 3.1 temperature bracket', () => {
    const validCases: {
      label: string;
      source: string;
      inputs: Record<string, number>;
    }[] = [
      {
        label: 'section_factor 4-sided unprotected',
        source: 'standards/en1993/gen1/cen/clauses/fire/section_factor.cso.py',
        inputs: { exposure_sides: 4, protection_type: 1 },
      },
      {
        label: 'section_factor 3-sided unprotected',
        source: 'standards/en1993/gen1/cen/clauses/fire/section_factor.cso.py',
        inputs: { exposure_sides: 3, protection_type: 1 },
      },
      {
        label: 'section_factor 4-sided box-encased',
        source: 'standards/en1993/gen1/cen/clauses/fire/section_factor.cso.py',
        inputs: { exposure_sides: 4, protection_type: 2 },
      },
      {
        label: 'section_factor 3-sided box-encased',
        source: 'standards/en1993/gen1/cen/clauses/fire/section_factor.cso.py',
        inputs: { exposure_sides: 3, protection_type: 2 },
      },
      {
        label: 'section_factor solid rectangle boundary (A = b * h)',
        source: 'standards/en1993/gen1/cen/clauses/fire/section_factor.cso.py',
        inputs: {
          area: 10000,
          full_perimeter: 400,
          width: 100,
          depth: 100,
          exposure_sides: 3,
          protection_type: 1,
        },
      },
      ...[
        20, 60, 100, 150, 250, 350, 450, 550, 650, 750, 850, 950, 1050, 1150,
        1200,
      ].map((temperature) => ({
        label: `temperature_reduction ${temperature} °C`,
        source:
          'standards/en1993/gen1/cen/clauses/fire/temperature_reduction.cso.py',
        inputs: { steel_temperature: temperature },
      })),
    ];

    for (const tc of validCases) {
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
  }, 120_000);

  test('invalid-input bounds, Literal choices, and assert preconditions reject cleanly', () => {
    const invalidCases: {
      label: string;
      source: string;
      inputs: Record<string, number>;
    }[] = [
      {
        label: 'section_factor area <= 0',
        source: 'standards/en1993/gen1/cen/clauses/fire/section_factor.cso.py',
        inputs: { area: 0 },
      },
      {
        label: 'section_factor full_perimeter <= 0',
        source: 'standards/en1993/gen1/cen/clauses/fire/section_factor.cso.py',
        inputs: { full_perimeter: -10 },
      },
      {
        label: 'section_factor width <= 0',
        source: 'standards/en1993/gen1/cen/clauses/fire/section_factor.cso.py',
        inputs: { width: 0 },
      },
      {
        label: 'section_factor depth <= 0',
        source: 'standards/en1993/gen1/cen/clauses/fire/section_factor.cso.py',
        inputs: { depth: 0 },
      },
      {
        label: 'section_factor invalid exposure_sides',
        source: 'standards/en1993/gen1/cen/clauses/fire/section_factor.cso.py',
        inputs: { exposure_sides: 2 },
      },
      {
        label: 'section_factor invalid protection_type',
        source: 'standards/en1993/gen1/cen/clauses/fire/section_factor.cso.py',
        inputs: { protection_type: 3 },
      },
      {
        label: 'section_factor precondition P_sec <= b_sec',
        source: 'standards/en1993/gen1/cen/clauses/fire/section_factor.cso.py',
        inputs: { full_perimeter: 150, width: 150 },
      },
      {
        label: 'section_factor precondition A_sec > b_sec * h_sec',
        source: 'standards/en1993/gen1/cen/clauses/fire/section_factor.cso.py',
        inputs: { area: 50000, width: 150, depth: 300 },
      },
      {
        label: 'temperature_reduction below 20 °C',
        source:
          'standards/en1993/gen1/cen/clauses/fire/temperature_reduction.cso.py',
        inputs: { steel_temperature: 19.9 },
      },
      {
        label: 'temperature_reduction negative temperature',
        source:
          'standards/en1993/gen1/cen/clauses/fire/temperature_reduction.cso.py',
        inputs: { steel_temperature: -10 },
      },
      {
        label: 'temperature_reduction above 1200 °C',
        source:
          'standards/en1993/gen1/cen/clauses/fire/temperature_reduction.cso.py',
        inputs: { steel_temperature: 1200.1 },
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

  test('non-duplicative physics invariants hold across fire section factor and temperature sweeps', () => {
    const invariantScript = `
import math
import sys

sys.path.insert(0, ${JSON.stringify(workCalcs)})

from _cso_bindings.standards.en1993.gen1.cen.clauses.fire.section_factor import calculate as section_factor
from _cso_bindings.standards.en1993.gen1.cen.clauses.fire.temperature_reduction import calculate as temperature_reduction

# 1. Section factor invariants: 3-sided <= 4-sided, positivity, area monotonicity, box equivalence
for prot in (1, 2):
    three = section_factor(exposure_sides=3, protection_type=prot)
    four = section_factor(exposure_sides=4, protection_type=prot)
    for out in (three, four):
        assert out["exposed_perimeter"] > 0.0
        assert out["exposed_surface_area"] > 0.0
        assert out["box_section_factor"] > 0.0
        assert out["section_factor"] > 0.0
    assert three["exposed_perimeter"] < four["exposed_perimeter"]
    assert three["exposed_surface_area"] < four["exposed_surface_area"]
    assert three["box_section_factor"] <= four["box_section_factor"]
    assert three["section_factor"] <= four["section_factor"]

# Box protection mode returns box_section_factor identically
for sides in (3, 4):
    box_res = section_factor(exposure_sides=sides, protection_type=2)
    assert math.isclose(box_res["section_factor"], box_res["box_section_factor"], rel_tol=1e-12)

# Re-entrant open profile: box-encased section factor <= unprotected section factor
for sides in (3, 4):
    unprot = section_factor(exposure_sides=sides, protection_type=1)
    box = section_factor(exposure_sides=sides, protection_type=2)
    assert box["section_factor"] < unprot["section_factor"]

# Degenerate limit: solid rectangle (P = 2*(b + h)) has identical profile and box section factors
for sides in (3, 4):
    rect_unprot = section_factor(
        area=45000.0,
        full_perimeter=900.0,
        width=150.0,
        depth=300.0,
        exposure_sides=sides,
        protection_type=1,
    )
    rect_box = section_factor(
        area=45000.0,
        full_perimeter=900.0,
        width=150.0,
        depth=300.0,
        exposure_sides=sides,
        protection_type=2,
    )
    assert math.isclose(rect_unprot["section_factor"], rect_box["section_factor"], rel_tol=1e-12)

# Monotonicity in cross-sectional area (heavier section heats slower -> lower A_m/V)
prev_amv = float("inf")
for area in (3000.0, 5380.0, 10000.0, 20000.0):
    amv = section_factor(area=area)["section_factor"]
    assert amv < prev_amv
    prev_amv = amv

# 2. Temperature reduction factor invariants: bounds in [0, 1], monotonicity, stress-strain ordering, continuity
keys = (
    "yield_reduction_factor",
    "proof_reduction_factor",
    "proportional_reduction_factor",
    "modulus_reduction_factor",
)
temps = [20.0] + [float(t) for t in range(50, 1201, 25)]
prev = {k: 1.0 for k in keys}
for theta in temps:
    res = temperature_reduction(steel_temperature=theta)
    for k in keys:
        val = res[k]
        assert math.isfinite(val)
        assert 0.0 <= val <= 1.0
        assert val <= prev[k] + 1e-12
        prev[k] = val
    # Physical stress-strain curve ordering: proportional limit <= 0.2% proof <= effective yield
    assert res["proportional_reduction_factor"] <= res["proof_reduction_factor"] + 1e-12
    assert res["proof_reduction_factor"] <= res["yield_reduction_factor"] + 1e-12

# Ambient retains strictly more capacity than extreme fire limit
ambient = temperature_reduction(steel_temperature=20.0)
extreme = temperature_reduction(steel_temperature=1200.0)
for k in keys:
    assert ambient[k] > extreme[k]

# Piecewise-linear continuity across every tabulated 100 °C knot point
for knot in range(100, 1200, 100):
    left = temperature_reduction(steel_temperature=knot - 1e-4)
    at = temperature_reduction(steel_temperature=float(knot))
    right = temperature_reduction(steel_temperature=knot + 1e-4)
    for k in keys:
        assert abs(left[k] - at[k]) < 1e-5
        assert abs(right[k] - at[k]) < 1e-5
`;

    const res = spawnSync(python, ['-c', invariantScript], {
      cwd: tempDir,
      encoding: 'utf8',
    });
    expect(res.status, `${res.stdout}\n${res.stderr}`).toBe(0);
  }, 30_000);
});

import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, rmSync } from 'node:fs';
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

const SHEAR_WEB_TENSION_MODULES = [
  {
    source: 'standards/en1993/gen1/cen/clauses/resistance/shear.cso.py',
    composed: false,
  },
  {
    source:
      'standards/en1993/gen1/cen/clauses/resistance/web_transverse_force.cso.py',
    composed: true,
  },
  {
    source: 'standards/en1993/gen1/cen/clauses/resistance/tension.cso.py',
    composed: false,
  },
  {
    source:
      'standards/en1993/gen1/cen/assemblies/hot_rolled_i/shear_web.cso.py',
    composed: true,
  },
  {
    source: 'standards/en1993/gen1/cen/assemblies/hot_rolled_i/tension.cso.py',
    composed: true,
  },
  {
    source: 'standards/en1993/gen1/cen/assemblies/pfc/shear_web.cso.py',
    composed: true,
  },
  {
    source: 'standards/en1993/gen1/cen/assemblies/pfc/tension.cso.py',
    composed: true,
  },
  {
    source: 'standards/en1993/gen1/cen/assemblies/chs/shear_web.cso.py',
    composed: true,
  },
  {
    source: 'standards/en1993/gen1/cen/assemblies/chs/tension.cso.py',
    composed: true,
  },
  {
    source: 'standards/en1993/gen1/cen/assemblies/shs/shear_web.cso.py',
    composed: true,
  },
  {
    source: 'standards/en1993/gen1/cen/assemblies/shs/tension.cso.py',
    composed: true,
  },
  {
    source: 'standards/en1993/gen1/cen/assemblies/rhs/shear_web.cso.py',
    composed: true,
  },
  {
    source: 'standards/en1993/gen1/cen/assemblies/rhs/tension.cso.py',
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
  _composed = true,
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

function executeAndDeriveApplicability(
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
  const applicability: Record<string, 'applicable' | 'not-applicable'> = {};
  for (const outcome of execution.applicabilityOutcomes ?? []) {
    applicability[outcome.applicabilityId] = outcome.value
      ? 'applicable'
      : 'not-applicable';
  }
  const rootOutputs: Record<string, number> = {};
  const outputReasons: Record<string, readonly string[]> = {};
  for (const item of execution.authoring?.outputs ?? []) {
    if (item.invocationId === execution.entry.invocationId) {
      rootOutputs[item.name] = item.value;
      outputReasons[item.name] =
        derived.reasonsBySymbolId.get(item.symbolId) ?? [];
    }
  }
  return { applicability, rootOutputs, outputReasons };
}

beforeAll(() => {
  tempDir = mkdtempSync(join(tmpdir(), 'cso-en1993-shear-web-tension-'));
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

describe('EN 1993 shear, web transverse force, and tension compile-first and invariant checks', () => {
  test('bindings check, strict lint, and html layout check pass across all 13 modules', () => {
    const bindingsCheck = runCso(['bindings', workCalcs, '--check']);
    expect(bindingsCheck.status, bindingsCheck.stderr).toBe(0);

    for (const mod of SHEAR_WEB_TENSION_MODULES) {
      const sourcePath = join(workCalcs, mod.source);
      const rootArgs = mod.composed ? ['--project-root', workCalcs] : [];
      const lint = runCso([
        'lint',
        sourcePath,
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
      expect(payload.ok, mod.source).toBe(true);
      expect(payload.counts.error, mod.source).toBe(0);
      expect(payload.counts.warning, mod.source).toBe(0);

      const outHtml = join(
        tempDir,
        `${mod.source.replaceAll('/', '_').replace('.cso.py', '.html')}`,
      );
      const html = runCso([
        'html',
        sourcePath,
        '--function',
        'calculate',
        ...rootArgs,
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
  }, 180_000);

  test('multi-branch cso verify passes across shear regimes, load types a/b/c, gross/net tension, NA, and hollow processes', () => {
    const validCases: {
      label: string;
      source: string;
      composed: boolean;
      inputs?: Record<string, number>;
    }[] = [
      // Layer B: shear.cso.py
      {
        label: 'shear low-shear regime (rho_V = 0)',
        source: 'standards/en1993/gen1/cen/clauses/resistance/shear.cso.py',
        composed: false,
        inputs: { applied_shear: 150 },
      },
      {
        label: 'shear high-shear regime (0 < rho_V < 1)',
        source: 'standards/en1993/gen1/cen/clauses/resistance/shear.cso.py',
        composed: false,
        inputs: { applied_shear: 400 },
      },
      {
        label: 'shear over-capacity regime (check fail + rho_V capped)',
        source: 'standards/en1993/gen1/cen/clauses/resistance/shear.cso.py',
        composed: false,
        inputs: { applied_shear: 700 },
      },
      {
        label: 'shear slender web with CEN eta = 1.2',
        source: 'standards/en1993/gen1/cen/clauses/resistance/shear.cso.py',
        composed: false,
        inputs: { web_depth: 800, web_thickness: 10, eta: 1.2 },
      },
      {
        label:
          'shear CHS branch (web_depth = 0, flat-web check not applicable)',
        source: 'standards/en1993/gen1/cen/clauses/resistance/shear.cso.py',
        composed: false,
        inputs: { web_depth: 0, applied_shear: 200 },
      },
      // Layer B: web_transverse_force.cso.py
      {
        label: 'web_transverse_force Type (a) slender web (m_2 active)',
        source:
          'standards/en1993/gen1/cen/clauses/resistance/web_transverse_force.cso.py',
        composed: false,
        inputs: { load_type: 1, web_depth: 600, web_thickness: 6 },
      },
      {
        label: 'web_transverse_force Type (a) stocky web (m_2 = 0, chi_F = 1)',
        source:
          'standards/en1993/gen1/cen/clauses/resistance/web_transverse_force.cso.py',
        composed: false,
        inputs: {
          load_type: 1,
          web_depth: 200,
          web_thickness: 16,
          flange_thickness: 20,
          stiff_bearing_length: 50,
        },
      },
      {
        label: 'web_transverse_force Type (b) opposing flanges',
        source:
          'standards/en1993/gen1/cen/clauses/resistance/web_transverse_force.cso.py',
        composed: false,
        inputs: { load_type: 2, stiff_bearing_length: 120 },
      },
      {
        label: 'web_transverse_force Type (c) end patch load uncapped k_F',
        source:
          'standards/en1993/gen1/cen/clauses/resistance/web_transverse_force.cso.py',
        composed: false,
        inputs: { load_type: 3, stiff_bearing_length: 80, end_distance: 40 },
      },
      {
        label: 'web_transverse_force Type (c) end patch load capped k_F = 6',
        source:
          'standards/en1993/gen1/cen/clauses/resistance/web_transverse_force.cso.py',
        composed: false,
        inputs: { load_type: 3, stiff_bearing_length: 250, end_distance: 200 },
      },
      {
        label: 'web_transverse_force Type (c) knife-edge zero bearing boundary',
        source:
          'standards/en1993/gen1/cen/clauses/resistance/web_transverse_force.cso.py',
        composed: false,
        inputs: { load_type: 3, stiff_bearing_length: 0, end_distance: 0 },
      },
      {
        label: 'web_transverse_force Cl. 6.3(1) bearing cap s_s > h_w',
        source:
          'standards/en1993/gen1/cen/clauses/resistance/web_transverse_force.cso.py',
        composed: false,
        inputs: { load_type: 1, web_depth: 300, stiff_bearing_length: 500 },
      },
      // Layer B: tension.cso.py
      {
        label: 'tension gross section (UK NA gamma_M2 = 1.1)',
        source: 'standards/en1993/gen1/cen/clauses/resistance/tension.cso.py',
        composed: false,
        inputs: { gross_area: 5380, net_area: 5380, gamma_m2: 1.1 },
      },
      {
        label: 'tension net-section fracture governing (CEN gamma_M2 = 1.25)',
        source: 'standards/en1993/gen1/cen/clauses/resistance/tension.cso.py',
        composed: false,
        inputs: { gross_area: 5380, net_area: 3800, gamma_m2: 1.25 },
      },
      // Layer C: hot_rolled_i
      {
        label: 'hot_rolled_i shear_web Type (a) low shear',
        source:
          'standards/en1993/gen1/cen/assemblies/hot_rolled_i/shear_web.cso.py',
        composed: true,
        inputs: { load_type: 1, applied_shear: 250 },
      },
      {
        label: 'hot_rolled_i shear_web Type (b) high shear CEN',
        source:
          'standards/en1993/gen1/cen/assemblies/hot_rolled_i/shear_web.cso.py',
        composed: true,
        inputs: {
          load_type: 2,
          applied_shear: 650,
          eta: 1.2,
        },
      },
      {
        label: 'hot_rolled_i shear_web Type (c) end load',
        source:
          'standards/en1993/gen1/cen/assemblies/hot_rolled_i/shear_web.cso.py',
        composed: true,
        inputs: { load_type: 3, stiff_bearing_length: 80, end_distance: 40 },
      },
      {
        label: 'hot_rolled_i tension gross (gamma_M2=1.1)',
        source:
          'standards/en1993/gen1/cen/assemblies/hot_rolled_i/tension.cso.py',
        composed: true,
        inputs: { gamma_m2: 1.1, net_area_ratio: 1.0 },
      },
      {
        label: 'hot_rolled_i tension net-section CEN (gamma_M2=1.25)',
        source:
          'standards/en1993/gen1/cen/assemblies/hot_rolled_i/tension.cso.py',
        composed: true,
        inputs: { gamma_m2: 1.25, net_area_ratio: 0.75 },
      },
      // Layer C: pfc
      {
        label: 'pfc shear_web Type (a) default',
        source: 'standards/en1993/gen1/cen/assemblies/pfc/shear_web.cso.py',
        composed: true,
        inputs: { load_type: 1, applied_shear: 150 },
      },
      {
        label: 'pfc shear_web Type (c) high shear',
        source: 'standards/en1993/gen1/cen/assemblies/pfc/shear_web.cso.py',
        composed: true,
        inputs: { load_type: 3, applied_shear: 450, end_distance: 30 },
      },
      {
        label: 'pfc tension gross (gamma_M2=1.1)',
        source: 'standards/en1993/gen1/cen/assemblies/pfc/tension.cso.py',
        composed: true,
        inputs: { gamma_m2: 1.1, net_area_ratio: 1.0 },
      },
      {
        label: 'pfc tension net-section CEN (gamma_M2=1.25)',
        source: 'standards/en1993/gen1/cen/assemblies/pfc/tension.cso.py',
        composed: true,
        inputs: { gamma_m2: 1.25, net_area_ratio: 0.8 },
      },
      // Layer C: chs
      {
        label: 'chs shear hot-finished EN 10210 low shear',
        source: 'standards/en1993/gen1/cen/assemblies/chs/shear_web.cso.py',
        composed: true,
        inputs: { manufacturing_process: 1, applied_shear: 150 },
      },
      {
        label: 'chs shear cold-formed EN 10219 high shear',
        source: 'standards/en1993/gen1/cen/assemblies/chs/shear_web.cso.py',
        composed: true,
        inputs: {
          manufacturing_process: 2,
          delivery_condition: 3,
          steel_grade: 420,
          applied_shear: 360,
        },
      },
      {
        label: 'chs tension hot-finished gross (gamma_M2=1.1)',
        source: 'standards/en1993/gen1/cen/assemblies/chs/tension.cso.py',
        composed: true,
        inputs: {
          manufacturing_process: 1,
          gamma_m2: 1.1,
          net_area_ratio: 1.0,
        },
      },
      {
        label: 'chs tension cold-formed net-section CEN (gamma_M2=1.25)',
        source: 'standards/en1993/gen1/cen/assemblies/chs/tension.cso.py',
        composed: true,
        inputs: {
          manufacturing_process: 2,
          gamma_m2: 1.25,
          net_area_ratio: 0.8,
        },
      },
      // Layer C: shs
      {
        label: 'shs shear hot-finished EN 10210',
        source: 'standards/en1993/gen1/cen/assemblies/shs/shear_web.cso.py',
        composed: true,
        inputs: { manufacturing_process: 1, applied_shear: 250 },
      },
      {
        label: 'shs shear cold-formed EN 10219 high shear',
        source: 'standards/en1993/gen1/cen/assemblies/shs/shear_web.cso.py',
        composed: true,
        inputs: { manufacturing_process: 2, applied_shear: 550, eta: 1.2 },
      },
      {
        label: 'shs tension hot-finished gross (gamma_M2=1.1)',
        source: 'standards/en1993/gen1/cen/assemblies/shs/tension.cso.py',
        composed: true,
        inputs: {
          manufacturing_process: 1,
          gamma_m2: 1.1,
          net_area_ratio: 1.0,
        },
      },
      {
        label: 'shs tension cold-formed net-section CEN (gamma_M2=1.25)',
        source: 'standards/en1993/gen1/cen/assemblies/shs/tension.cso.py',
        composed: true,
        inputs: {
          manufacturing_process: 2,
          gamma_m2: 1.25,
          net_area_ratio: 0.75,
        },
      },
      // Layer C: rhs
      {
        label: 'rhs shear hot-finished EN 10210',
        source: 'standards/en1993/gen1/cen/assemblies/rhs/shear_web.cso.py',
        composed: true,
        inputs: { manufacturing_process: 1, applied_shear: 250 },
      },
      {
        label: 'rhs shear cold-formed EN 10219 high shear',
        source: 'standards/en1993/gen1/cen/assemblies/rhs/shear_web.cso.py',
        composed: true,
        inputs: { manufacturing_process: 2, applied_shear: 500, eta: 1.2 },
      },
      {
        label: 'rhs tension hot-finished gross (gamma_M2=1.1)',
        source: 'standards/en1993/gen1/cen/assemblies/rhs/tension.cso.py',
        composed: true,
        inputs: {
          manufacturing_process: 1,
          gamma_m2: 1.1,
          net_area_ratio: 1.0,
        },
      },
      {
        label: 'rhs tension cold-formed net-section CEN (gamma_M2=1.25)',
        source: 'standards/en1993/gen1/cen/assemblies/rhs/tension.cso.py',
        composed: true,
        inputs: {
          manufacturing_process: 2,
          gamma_m2: 1.25,
          net_area_ratio: 0.75,
        },
      },
    ];

    for (const tc of validCases) {
      const outcome = verifyCase(tc.source, tc.inputs, tc.composed);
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

  test('invalid-input bounds, Literal choices, and assert preconditions reject cleanly', () => {
    const invalidCases: {
      label: string;
      source: string;
      composed: boolean;
      inputs: Record<string, number>;
    }[] = [
      {
        label: 'shear non-positive shear_area',
        source: 'standards/en1993/gen1/cen/clauses/resistance/shear.cso.py',
        composed: false,
        inputs: { shear_area: 0 },
      },
      {
        label: 'shear negative applied_shear',
        source: 'standards/en1993/gen1/cen/clauses/resistance/shear.cso.py',
        composed: false,
        inputs: { applied_shear: -10 },
      },
      {
        label: 'shear eta out of bounds (> 1.2)',
        source: 'standards/en1993/gen1/cen/clauses/resistance/shear.cso.py',
        composed: false,
        inputs: { eta: 1.3 },
      },
      {
        label: 'web_transverse_force invalid load_type choice',
        source:
          'standards/en1993/gen1/cen/clauses/resistance/web_transverse_force.cso.py',
        composed: false,
        inputs: { load_type: 4 },
      },
      {
        label: 'web_transverse_force s_s > a_st precondition',
        source:
          'standards/en1993/gen1/cen/clauses/resistance/web_transverse_force.cso.py',
        composed: false,
        inputs: { stiff_bearing_length: 2500, stiffener_spacing: 2000 },
      },
      {
        label: 'tension net_area > gross_area precondition',
        source: 'standards/en1993/gen1/cen/clauses/resistance/tension.cso.py',
        composed: false,
        inputs: { gross_area: 4000, net_area: 4500 },
      },
      {
        label: 'tension net_area <= 0 bound',
        source: 'standards/en1993/gen1/cen/clauses/resistance/tension.cso.py',
        composed: false,
        inputs: { net_area: 0 },
      },
      {
        label: 'hot_rolled_i shear_web s_s > a_st precondition',
        source:
          'standards/en1993/gen1/cen/assemblies/hot_rolled_i/shear_web.cso.py',
        composed: true,
        inputs: { stiff_bearing_length: 2500, stiffener_spacing: 2000 },
      },
      {
        label: 'hot_rolled_i tension net_area_ratio > 1 bound',
        source:
          'standards/en1993/gen1/cen/assemblies/hot_rolled_i/tension.cso.py',
        composed: true,
        inputs: { net_area_ratio: 1.05 },
      },
      {
        label: 'pfc tension S420 with EN 10025-2 precondition',
        source: 'standards/en1993/gen1/cen/assemblies/pfc/tension.cso.py',
        composed: true,
        inputs: { steel_grade: 420, en10025_part: 2 },
      },
      {
        label: 'chs tension wall_thickness >= d_out / 2 precondition',
        source: 'standards/en1993/gen1/cen/assemblies/chs/tension.cso.py',
        composed: true,
        inputs: { outside_diameter: 100, wall_thickness: 50 },
      },
      {
        label: 'shs shear cold-formed thickness > 40 mm precondition',
        source: 'standards/en1993/gen1/cen/assemblies/shs/shear_web.cso.py',
        composed: true,
        inputs: {
          section_depth: 300,
          wall_thickness: 45,
          manufacturing_process: 2,
        },
      },
      {
        label: 'rhs tension net_area_ratio <= 0 bound',
        source: 'standards/en1993/gen1/cen/assemblies/rhs/tension.cso.py',
        composed: true,
        inputs: { net_area_ratio: 0 },
      },
    ];

    for (const tc of invalidCases) {
      const outcome = verifyCase(tc.source, tc.inputs, tc.composed);
      expect(outcome.status, `${tc.label} should reject`).not.toBe(0);
      expect(outcome.parsed.ok, `${tc.label} should report ok=false`).toBe(
        false,
      );
    }
  }, 180_000);

  test('non-duplicative physics invariants hold across shear, web transverse force, tension, and RHS/SHS symmetry', () => {
    const invariantScript = `
import math
import sys

sys.path.insert(0, ${JSON.stringify(workCalcs)})

from _cso_bindings.standards.en1993.gen1.cen.clauses.resistance.shear import calculate as shear_primitive
from _cso_bindings.standards.en1993.gen1.cen.clauses.resistance.web_transverse_force import calculate as web_force_primitive
from _cso_bindings.standards.en1993.gen1.cen.clauses.resistance.tension import calculate as tension_primitive
from _cso_bindings.standards.en1993.gen1.cen.assemblies.hot_rolled_i.shear_web import calculate as i_shear_web
from _cso_bindings.standards.en1993.gen1.cen.assemblies.hot_rolled_i.tension import calculate as i_tension
from _cso_bindings.standards.en1993.gen1.cen.assemblies.pfc.shear_web import calculate as pfc_shear_web
from _cso_bindings.standards.en1993.gen1.cen.assemblies.pfc.tension import calculate as pfc_tension
from _cso_bindings.standards.en1993.gen1.cen.assemblies.chs.shear_web import calculate as chs_shear
from _cso_bindings.standards.en1993.gen1.cen.assemblies.chs.tension import calculate as chs_tension
from _cso_bindings.standards.en1993.gen1.cen.assemblies.shs.shear_web import calculate as shs_shear
from _cso_bindings.standards.en1993.gen1.cen.assemblies.shs.tension import calculate as shs_tension
from _cso_bindings.standards.en1993.gen1.cen.assemblies.rhs.shear_web import calculate as rhs_shear
from _cso_bindings.standards.en1993.gen1.cen.assemblies.rhs.tension import calculate as rhs_tension
from _cso_bindings.standards.en1993.gen1.cen.assemblies.welded_i.tension import calculate as welded_i_tension

# 1. Shear reduction factor bounds (0 <= rho_V <= 1) and monotonicity in applied shear V_Ed
base_shear = shear_primitive(applied_shear=0.0)
v_pl = base_shear["plastic_shear_resistance"]
assert v_pl > 0.0
prev_rho = 0.0
for ratio in (0.0, 0.25, 0.5, 0.6, 0.75, 0.9, 1.0, 1.2):
    out = shear_primitive(applied_shear=ratio * v_pl)
    rho = out["high_shear_reduction_factor"]
    assert math.isfinite(rho)
    assert 0.0 <= rho <= 1.0
    assert rho >= prev_rho - 1e-12
    if ratio <= 0.5:
        assert rho == 0.0
    elif ratio < 1.0:
        assert 0.0 < rho < 1.0
    else:
        assert rho == 1.0
    prev_rho = rho

# 1b. Pure CEN defaults (eta = 1.2, gamma_M2 = 1.25) and EN 1993-1-1 Cl. 6.2.6(3)(a)
#     hot_rolled_i eta * h_w * t_w shear-area floor fix
def_shear = shear_primitive()
exp_cen_shear = shear_primitive(eta=1.2)
assert math.isclose(
    def_shear["shear_buckling_slenderness_limit"],
    exp_cen_shear["shear_buckling_slenderness_limit"],
    rel_tol=1e-12,
)
def_tens = tension_primitive(gross_area=5380.0, net_area=4000.0)
exp_cen_tens = tension_primitive(gross_area=5380.0, net_area=4000.0, gamma_m2=1.25)
assert math.isclose(
    def_tens["ultimate_tension_resistance"],
    exp_cen_tens["ultimate_tension_resistance"],
    rel_tol=1e-12,
)

# 457x191 UB: geometric A_v = A - 2 b t_f + (t_w + 2 r) t_f < 1.2 * h_w * t_w,
# so CEN eta = 1.2 strictly activates the Cl. 6.2.6(3)(a) eta * h_w * t_w floor.
ub_kw = {
    "section_depth": 457.0,
    "section_width": 191.0,
    "web_thickness": 8.5,
    "flange_thickness": 12.7,
    "root_radius": 10.2,
}
ub_eta_10 = i_shear_web(**ub_kw, eta=1.0)
ub_eta_12 = i_shear_web(**ub_kw, eta=1.2)
ub_default = i_shear_web(**ub_kw)
expected_floor = 1.2 * (457.0 - 2.0 * 12.7) * 8.5
assert math.isclose(ub_default["shear_area_z"], ub_eta_12["shear_area_z"], rel_tol=1e-12)
assert math.isclose(ub_eta_12["shear_area_z"], expected_floor, rel_tol=1e-12)
assert ub_eta_12["shear_area_z"] > ub_eta_10["shear_area_z"]
assert ub_eta_12["plastic_shear_resistance"] > ub_eta_10["plastic_shear_resistance"]

# 2. Web transverse force invariants across load types (a), (b), (c):
#    F_Rd > 0, 0 < chi_F <= 1, F_Rd non-decreasing in stiff bearing length s_s,
#    and Type (a) (one-flange shear-resisted, k_F = 6 + ...) >= Type (b) (opposing flanges, k_F = 3.5 + ...)
for load_type in (1, 2, 3):
    prev_f_rd = 0.0
    for s_s in (0.0, 50.0, 100.0, 200.0, 400.0):
        out = web_force_primitive(load_type=load_type, stiff_bearing_length=s_s)
        f_rd = out["transverse_force_resistance"]
        chi_f = out["reduction_factor"]
        assert math.isfinite(f_rd) and f_rd > 0.0
        assert 0.0 < chi_f <= 1.0
        assert f_rd >= prev_f_rd - 1e-9
        prev_f_rd = f_rd

for s_s in (50.0, 150.0):
    type_a = web_force_primitive(load_type=1, stiff_bearing_length=s_s)
    type_b = web_force_primitive(load_type=2, stiff_bearing_length=s_s)
    assert type_a["buckling_coefficient"] > type_b["buckling_coefficient"]
    assert type_a["transverse_force_resistance"] >= type_b["transverse_force_resistance"]

# EN 1993-1-5 Cl. 6.5(3): Type (c) end loading includes Eq. (6.10) in min(...), so
# Type (c) F_Rd <= Type (a) F_Rd at equal s_s across both small and large end distances c.
for web_cfg in (
    {},
    {"web_depth": 200.0, "web_thickness": 16.0, "flange_thickness": 20.0},
):
    for s_s in (0.0, 50.0, 150.0, 300.0):
        type_a = web_force_primitive(load_type=1, stiff_bearing_length=s_s, **web_cfg)
        for c_end in (0.0, 40.0, 200.0, 500.0, 1000.0):
            type_c = web_force_primitive(
                load_type=3,
                stiff_bearing_length=s_s,
                end_distance=c_end,
                **web_cfg,
            )
            assert type_c["buckling_coefficient"] <= type_a["buckling_coefficient"] + 1e-12
            assert type_c["effective_loaded_length"] <= type_a["effective_loaded_length"] + 1e-12
            assert type_c["transverse_force_resistance"] <= type_a["transverse_force_resistance"] + 1e-12

# EN 1993-1-5 Cl. 6.3(1): stiff bearing length s_s is capped at clear web depth h_w,
# so F_Rd(s_s > h_w) == F_Rd(s_s = h_w) across all load types.
h_w_cap = 300.0
for load_type in (1, 2, 3):
    at_cap = web_force_primitive(
        load_type=load_type,
        web_depth=h_w_cap,
        stiff_bearing_length=h_w_cap,
        stiffener_spacing=2000.0,
        end_distance=40.0,
    )
    for s_s_over in (h_w_cap + 100.0, 2.0 * h_w_cap, 1000.0):
        above_cap = web_force_primitive(
            load_type=load_type,
            web_depth=h_w_cap,
            stiff_bearing_length=s_s_over,
            stiffener_spacing=2000.0,
            end_distance=40.0,
        )
        assert math.isclose(
            above_cap["buckling_coefficient"],
            at_cap["buckling_coefficient"],
            rel_tol=1e-12,
        )
        assert math.isclose(
            above_cap["effective_loaded_length"],
            at_cap["effective_loaded_length"],
            rel_tol=1e-12,
        )
        assert math.isclose(
            above_cap["transverse_force_resistance"],
            at_cap["transverse_force_resistance"],
            rel_tol=1e-12,
        )

# Profile-level F_Rd monotonicity in s_s for hot_rolled_i and pfc
for profile_fn in (i_shear_web, pfc_shear_web):
    for load_type in (1, 2, 3):
        prev_f_rd = 0.0
        for s_s in (20.0, 100.0, 250.0):
            out = profile_fn(load_type=load_type, stiff_bearing_length=s_s)
            assert 0.0 <= out["high_shear_reduction_factor"] <= 1.0
            assert 0.0 < out["web_transverse_reduction_factor"] <= 1.0
            assert out["transverse_force_resistance"] >= prev_f_rd - 1e-9
            prev_f_rd = out["transverse_force_resistance"]

# 3. Tension invariants (EN 1993-1-1 Cl. 6.2.3(2)):
#    - Unperforated (A_net == A_sec, r_net == 1.0): Eq. (6.7) net-section fracture does not
#      apply, so N_t,Rd == N_pl,Rd exactly and is independent of UK vs CEN gamma_M2.
#    - Perforated (A_net < A_sec, r_net < 1.0): N_t,Rd == min(N_pl,Rd, N_u,Rd) <= N_u,Rd,
#      UK NA (gamma_M2 = 1.1) >= CEN NA (gamma_M2 = 1.25), monotonic in net_area_ratio.
for gamma_m2 in (1.1, 1.25):
    for fy, fu in ((355.0, 470.0), (460.0, 540.0)):
        for net_ratio in (0.6, 0.75, 0.85, 1.0):
            prim = tension_primitive(
                gross_area=5000.0,
                net_area=5000.0 * net_ratio,
                yield_strength=fy,
                ultimate_strength=fu,
                gamma_m2=gamma_m2,
            )
            if net_ratio == 1.0:
                assert math.isclose(
                    prim["tension_resistance"],
                    prim["plastic_tension_resistance"],
                    rel_tol=1e-12,
                )
            else:
                assert math.isclose(
                    prim["tension_resistance"],
                    min(
                        prim["plastic_tension_resistance"],
                        prim["ultimate_tension_resistance"],
                    ),
                    rel_tol=1e-12,
                )
                assert prim["tension_resistance"] <= prim["ultimate_tension_resistance"] + 1e-12

# Explicit unperforated regression on tension primitive: CEN S355 and UK S460 must not suffer
# spurious Eq. (6.7) net-section fracture penalty when A_net == A_sec.
prim_cen_s355 = tension_primitive(
    gross_area=5380.0,
    net_area=5380.0,
    yield_strength=355.0,
    ultimate_strength=470.0,
    gamma_m2=1.25,
)
assert prim_cen_s355["ultimate_tension_resistance"] < prim_cen_s355["plastic_tension_resistance"]
assert math.isclose(
    prim_cen_s355["tension_resistance"],
    prim_cen_s355["plastic_tension_resistance"],
    rel_tol=1e-12,
)

prim_uk_s460 = tension_primitive(
    gross_area=5380.0,
    net_area=5380.0,
    yield_strength=460.0,
    ultimate_strength=540.0,
    gamma_m2=1.1,
)
assert prim_uk_s460["ultimate_tension_resistance"] < prim_uk_s460["plastic_tension_resistance"]
assert math.isclose(
    prim_uk_s460["tension_resistance"],
    prim_uk_s460["plastic_tension_resistance"],
    rel_tol=1e-12,
)

for tension_fn in (
    i_tension,
    pfc_tension,
    welded_i_tension,
    chs_tension,
    shs_tension,
    rhs_tension,
):
    prev_n_t_uk = 0.0
    prev_n_t_cen = 0.0
    for r_net in (0.6, 0.75, 0.85, 1.0):
        uk = tension_fn(gamma_m2=1.1, net_area_ratio=r_net)
        cen = tension_fn(gamma_m2=1.25, net_area_ratio=r_net)
        assert uk["ultimate_tension_resistance"] > cen["ultimate_tension_resistance"]
        if r_net == 1.0:
            for out in (uk, cen):
                assert out["tension_resistance"] > 0.0
                assert math.isclose(
                    out["tension_resistance"],
                    out["plastic_tension_resistance"],
                    rel_tol=1e-12,
                )
            assert math.isclose(
                uk["tension_resistance"], cen["tension_resistance"], rel_tol=1e-12
            )
            assert cen["tension_resistance"] > cen["ultimate_tension_resistance"]
        else:
            for out in (uk, cen):
                assert out["tension_resistance"] > 0.0
                assert math.isclose(
                    out["tension_resistance"],
                    min(
                        out["plastic_tension_resistance"],
                        out["ultimate_tension_resistance"],
                    ),
                    rel_tol=1e-12,
                )
                assert out["tension_resistance"] <= out["ultimate_tension_resistance"] + 1e-12
            assert uk["tension_resistance"] >= cen["tension_resistance"] - 1e-12
        assert uk["tension_resistance"] >= prev_n_t_uk - 1e-12
        assert cen["tension_resistance"] >= prev_n_t_cen - 1e-12
        prev_n_t_uk = uk["tension_resistance"]
        prev_n_t_cen = cen["tension_resistance"]

# Explicit unperforated (r_net = 1.0) gamma_M2 = 1.1 S460 and CEN S355 checks across all 6 profile callers
for open_fn in (i_tension, pfc_tension, welded_i_tension):
    cen_s355 = open_fn(steel_grade=355, en10025_part=2, gamma_m2=1.25, net_area_ratio=1.0)
    uk_s460 = open_fn(steel_grade=460, en10025_part=3, gamma_m2=1.1, net_area_ratio=1.0)
    for out in (cen_s355, uk_s460):
        assert out["ultimate_tension_resistance"] < out["plastic_tension_resistance"]
        assert math.isclose(
            out["tension_resistance"],
            out["plastic_tension_resistance"],
            rel_tol=1e-12,
        )

for hollow_fn in (chs_tension, shs_tension, rhs_tension):
    cen_s355 = hollow_fn(
        steel_grade=355, delivery_condition=1, gamma_m2=1.25, net_area_ratio=1.0
    )
    uk_s460 = hollow_fn(
        steel_grade=460, delivery_condition=2, gamma_m2=1.1, net_area_ratio=1.0
    )
    for out in (cen_s355, uk_s460):
        assert out["ultimate_tension_resistance"] < out["plastic_tension_resistance"]
        assert math.isclose(
            out["tension_resistance"],
            out["plastic_tension_resistance"],
            rel_tol=1e-12,
        )

# 4. Symmetry / degenerate limit: RHS(h = b) == SHS(h) across EN 10210 & EN 10219
for process in (1, 2):
    shs_s = shs_shear(
        section_depth=200.0,
        wall_thickness=10.0,
        manufacturing_process=process,
        applied_shear=300.0,
    )
    rhs_s = rhs_shear(
        section_depth=200.0,
        section_width=200.0,
        wall_thickness=10.0,
        manufacturing_process=process,
        applied_shear=300.0,
    )
    for key in shs_s:
        assert math.isclose(shs_s[key], rhs_s[key], rel_tol=1e-12), f"shear mismatch on {key}"

    shs_t = shs_tension(
        section_depth=200.0,
        wall_thickness=10.0,
        manufacturing_process=process,
        net_area_ratio=0.85,
    )
    rhs_t = rhs_tension(
        section_depth=200.0,
        section_width=200.0,
        wall_thickness=10.0,
        manufacturing_process=process,
        net_area_ratio=0.85,
    )
    for key in shs_t:
        assert math.isclose(shs_t[key], rhs_t[key], rel_tol=1e-12), f"tension mismatch on {key}"

# 5. CHS shear symmetry and positive resistance across EN 10210 & EN 10219
for process in (1, 2):
    chs_s = chs_shear(manufacturing_process=process, applied_shear=200.0)
    assert math.isclose(chs_s["shear_area_y"], chs_s["shear_area_z"], rel_tol=1e-12)
    assert chs_s["plastic_shear_resistance"] > 0.0
    assert 0.0 <= chs_s["high_shear_reduction_factor"] <= 1.0
`;

    const res = spawnSync(python, ['-c', invariantScript], {
      cwd: tempDir,
      encoding: 'utf8',
    });
    expect(res.status, `${res.stdout}\n${res.stderr}`).toBe(0);
  }, 30_000);

  test('EN 1993-1-1 Cl. 6.2.3(2)(b) applicability marks N_u,Rd Not applicable when A_net == A_sec without tainting N_t,Rd', () => {
    const primSource =
      'standards/en1993/gen1/cen/clauses/resistance/tension.cso.py';

    // Direct primitive: unperforated CEN S355 (f_y = 355, f_u = 470, gamma_M2 = 1.25)
    const primCenS355 = executeAndDeriveApplicability(primSource, {
      gross_area: 5380,
      net_area: 5380,
      yield_strength: 355,
      ultimate_strength: 470,
      gamma_m2: 1.25,
    });
    expect(primCenS355.applicability['net-section-at-holes']).toBe(
      'not-applicable',
    );
    expect(
      primCenS355.outputReasons.ultimate_tension_resistance.length,
    ).toBeGreaterThan(0);
    expect(primCenS355.outputReasons.plastic_tension_resistance).toEqual([]);
    expect(primCenS355.outputReasons.tension_resistance).toEqual([]);
    expect(primCenS355.rootOutputs.tension_resistance).toBeCloseTo(
      primCenS355.rootOutputs.plastic_tension_resistance,
      10,
    );
    expect(primCenS355.rootOutputs.tension_resistance).toBeGreaterThan(
      primCenS355.rootOutputs.ultimate_tension_resistance,
    );

    // Direct primitive: unperforated UK S460 (f_y = 460, f_u = 540, gamma_M2 = 1.1)
    const primUkS460 = executeAndDeriveApplicability(primSource, {
      gross_area: 5380,
      net_area: 5380,
      yield_strength: 460,
      ultimate_strength: 540,
      gamma_m2: 1.1,
    });
    expect(primUkS460.applicability['net-section-at-holes']).toBe(
      'not-applicable',
    );
    expect(
      primUkS460.outputReasons.ultimate_tension_resistance.length,
    ).toBeGreaterThan(0);
    expect(primUkS460.outputReasons.tension_resistance).toEqual([]);
    expect(primUkS460.rootOutputs.tension_resistance).toBeCloseTo(
      primUkS460.rootOutputs.plastic_tension_resistance,
      10,
    );
    expect(primUkS460.rootOutputs.tension_resistance).toBeGreaterThan(
      primUkS460.rootOutputs.ultimate_tension_resistance,
    );

    // Direct primitive: perforated (r_net = 0.85 and 0.75) -> Eq. (6.7) applicable and governs
    for (const rNet of [0.85, 0.75]) {
      const primPerforated = executeAndDeriveApplicability(primSource, {
        gross_area: 5380,
        net_area: 5380 * rNet,
        yield_strength: 355,
        ultimate_strength: 470,
        gamma_m2: 1.25,
      });
      expect(primPerforated.applicability['net-section-at-holes']).toBe(
        'applicable',
      );
      expect(primPerforated.outputReasons.ultimate_tension_resistance).toEqual(
        [],
      );
      expect(primPerforated.outputReasons.tension_resistance).toEqual([]);
      expect(primPerforated.rootOutputs.tension_resistance).toBeCloseTo(
        primPerforated.rootOutputs.ultimate_tension_resistance,
        10,
      );
      expect(primPerforated.rootOutputs.tension_resistance).toBeLessThan(
        primPerforated.rootOutputs.plastic_tension_resistance,
      );
    }

    // Composed callers: hot_rolled_i and chs at r_net = 1.0 (unperforated) vs r_net = 0.75 (perforated)
    const composedCases: Array<{
      label: string;
      source: string;
      inputs: Record<string, number>;
      perforated: boolean;
    }> = [
      {
        label: 'hot_rolled_i CEN S355 gross',
        source:
          'standards/en1993/gen1/cen/assemblies/hot_rolled_i/tension.cso.py',
        inputs: {
          steel_grade: 355,
          en10025_part: 2,
          gamma_m2: 1.25,
          net_area_ratio: 1.0,
        },
        perforated: false,
      },
      {
        label: 'hot_rolled_i gamma_M2=1.1 S460 gross',
        source:
          'standards/en1993/gen1/cen/assemblies/hot_rolled_i/tension.cso.py',
        inputs: {
          steel_grade: 460,
          en10025_part: 3,
          gamma_m2: 1.1,
          net_area_ratio: 1.0,
        },
        perforated: false,
      },
      {
        label: 'hot_rolled_i CEN S355 net',
        source:
          'standards/en1993/gen1/cen/assemblies/hot_rolled_i/tension.cso.py',
        inputs: {
          steel_grade: 355,
          en10025_part: 2,
          gamma_m2: 1.25,
          net_area_ratio: 0.75,
        },
        perforated: true,
      },
      {
        label: 'chs CEN S355 gross',
        source: 'standards/en1993/gen1/cen/assemblies/chs/tension.cso.py',
        inputs: {
          steel_grade: 355,
          delivery_condition: 1,
          gamma_m2: 1.25,
          net_area_ratio: 1.0,
        },
        perforated: false,
      },
      {
        label: 'chs gamma_M2=1.1 S460 gross',
        source: 'standards/en1993/gen1/cen/assemblies/chs/tension.cso.py',
        inputs: {
          steel_grade: 460,
          delivery_condition: 2,
          gamma_m2: 1.1,
          net_area_ratio: 1.0,
        },
        perforated: false,
      },
      {
        label: 'chs CEN S355 net',
        source: 'standards/en1993/gen1/cen/assemblies/chs/tension.cso.py',
        inputs: {
          steel_grade: 355,
          delivery_condition: 1,
          gamma_m2: 1.25,
          net_area_ratio: 0.75,
        },
        perforated: true,
      },
    ];

    for (const tc of composedCases) {
      const outcome = executeAndDeriveApplicability(tc.source, tc.inputs);
      expect(outcome.outputReasons.tension_resistance, tc.label).toEqual([]);
      expect(
        outcome.outputReasons.plastic_tension_resistance,
        tc.label,
      ).toEqual([]);
      if (tc.perforated) {
        expect(outcome.applicability['net-section-at-holes'], tc.label).toBe(
          'applicable',
        );
        expect(
          outcome.outputReasons.ultimate_tension_resistance,
          tc.label,
        ).toEqual([]);
        expect(outcome.rootOutputs.tension_resistance, tc.label).toBeCloseTo(
          outcome.rootOutputs.ultimate_tension_resistance,
          10,
        );
      } else {
        expect(outcome.applicability['net-section-at-holes'], tc.label).toBe(
          'not-applicable',
        );
        expect(
          outcome.outputReasons.ultimate_tension_resistance.length,
          tc.label,
        ).toBeGreaterThan(0);
        expect(outcome.rootOutputs.tension_resistance, tc.label).toBeCloseTo(
          outcome.rootOutputs.plastic_tension_resistance,
          10,
        );
        expect(
          outcome.rootOutputs.tension_resistance,
          tc.label,
        ).toBeGreaterThan(outcome.rootOutputs.ultimate_tension_resistance);
      }
    }
  }, 60_000);
});

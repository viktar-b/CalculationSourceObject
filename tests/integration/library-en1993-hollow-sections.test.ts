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

const HOLLOW_SECTION_MODULES = [
  {
    source: 'standards/en1993/gen1/cen/assemblies/ehs/properties.cso.py',
    needsProjectRoot: true,
  },
  {
    source: 'standards/en1993/gen1/cen/assemblies/chs/properties.cso.py',
    needsProjectRoot: true,
  },
  {
    source:
      'standards/en1993/gen1/cen/assemblies/chs/effective_compression.cso.py',
    needsProjectRoot: true,
  },
  {
    source: 'standards/en1993/gen1/cen/assemblies/chs/effective_bending.cso.py',
    needsProjectRoot: true,
  },
  {
    source: 'standards/en1993/gen1/cen/assemblies/chs/compression.cso.py',
    needsProjectRoot: true,
  },
  {
    source: 'standards/en1993/gen1/cen/assemblies/shs/properties.cso.py',
    needsProjectRoot: true,
  },
  {
    source:
      'standards/en1993/gen1/cen/assemblies/shs/effective_compression.cso.py',
    needsProjectRoot: true,
  },
  {
    source: 'standards/en1993/gen1/cen/assemblies/shs/effective_bending.cso.py',
    needsProjectRoot: true,
  },
  {
    source: 'standards/en1993/gen1/cen/assemblies/shs/compression.cso.py',
    needsProjectRoot: true,
  },
  {
    source: 'standards/en1993/gen1/cen/assemblies/rhs/properties.cso.py',
    needsProjectRoot: true,
  },
  {
    source:
      'standards/en1993/gen1/cen/assemblies/rhs/effective_compression.cso.py',
    needsProjectRoot: true,
  },
  {
    source: 'standards/en1993/gen1/cen/assemblies/rhs/effective_bending.cso.py',
    needsProjectRoot: true,
  },
  {
    source: 'standards/en1993/gen1/cen/assemblies/rhs/compression.cso.py',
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

function verifyCase(
  relSource: string,
  inputs: Record<string, number> = {},
  _needsProjectRoot = true,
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

beforeAll(() => {
  tempDir = mkdtempSync(join(tmpdir(), 'cso-en1993-hollow-'));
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

describe('EN 1993 hollow sections (CHS, SHS, RHS, EHS) compile-first and invariant checks', () => {
  test('bindings check and strict lint pass across all hollow-section modules', () => {
    const bindingsCheck = runCso(['bindings', workCalcs, '--check']);
    expect(bindingsCheck.status, bindingsCheck.stderr).toBe(0);

    for (const mod of HOLLOW_SECTION_MODULES) {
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

  test('multi-branch cso verify passes across EN 10210 & EN 10219, grades, classes, and shell regimes', () => {
    const validCases: {
      label: string;
      source: string;
      needsProjectRoot?: boolean;
      inputs?: Record<string, number>;
    }[] = [
      // EHS
      {
        label: 'EHS properties elliptical default',
        source: 'standards/en1993/gen1/cen/assemblies/ehs/properties.cso.py',
        needsProjectRoot: false,
      },
      {
        label: 'EHS properties circular limit h=b',
        source: 'standards/en1993/gen1/cen/assemblies/ehs/properties.cso.py',
        needsProjectRoot: false,
        inputs: {
          major_outer_diameter: 200,
          minor_outer_diameter: 200,
          wall_thickness: 10,
        },
      },
      // CHS properties
      {
        label: 'CHS properties thick wall',
        source: 'standards/en1993/gen1/cen/assemblies/chs/properties.cso.py',
        needsProjectRoot: false,
        inputs: { outside_diameter: 323.9, wall_thickness: 25 },
      },
      // CHS effective compression (Class 1/2/3/4, EN 10210 & EN 10219, short/medium/long shell)
      {
        label: 'CHS eff compression hot-finished Class 1 S275',
        source:
          'standards/en1993/gen1/cen/assemblies/chs/effective_compression.cso.py',
        inputs: {
          outside_diameter: 168.3,
          wall_thickness: 8,
          manufacturing_process: 1,
          steel_grade: 275,
          delivery_condition: 1,
        },
      },
      {
        label: 'CHS eff compression cold-formed Class 2 S355',
        source:
          'standards/en1993/gen1/cen/assemblies/chs/effective_compression.cso.py',
        inputs: {
          outside_diameter: 219.1,
          wall_thickness: 5,
          manufacturing_process: 2,
          steel_grade: 355,
          delivery_condition: 1,
        },
      },
      {
        label: 'CHS eff compression hot-finished Class 3 S420NH',
        source:
          'standards/en1993/gen1/cen/assemblies/chs/effective_compression.cso.py',
        inputs: {
          outside_diameter: 273.0,
          wall_thickness: 6,
          manufacturing_process: 1,
          steel_grade: 420,
          delivery_condition: 2,
        },
      },
      {
        label: 'CHS eff compression Class 4 short shell (Q=40, BC1-BC1)',
        source:
          'standards/en1993/gen1/cen/assemblies/chs/effective_compression.cso.py',
        inputs: {
          outside_diameter: 508.0,
          wall_thickness: 5,
          manufacturing_process: 1,
          steel_grade: 460,
          delivery_condition: 2,
          shell_length: 40,
          fabrication_quality: 40,
          boundary_condition_factor: 6,
        },
      },
      {
        label: 'CHS eff compression Class 4 medium shell cold-formed S420MH',
        source:
          'standards/en1993/gen1/cen/assemblies/chs/effective_compression.cso.py',
        inputs: {
          outside_diameter: 508.0,
          wall_thickness: 5,
          manufacturing_process: 2,
          steel_grade: 420,
          delivery_condition: 3,
          shell_length: 500,
          fabrication_quality: 25,
          boundary_condition_factor: 3,
        },
      },
      {
        label: 'CHS eff compression Class 4 long shell',
        source:
          'standards/en1993/gen1/cen/assemblies/chs/effective_compression.cso.py',
        inputs: {
          outside_diameter: 508.0,
          wall_thickness: 5,
          manufacturing_process: 2,
          steel_grade: 355,
          delivery_condition: 1,
          shell_length: 6000,
          fabrication_quality: 16,
          boundary_condition_factor: 1,
        },
      },
      // CHS effective bending
      {
        label: 'CHS eff bending hot-finished Class 1',
        source:
          'standards/en1993/gen1/cen/assemblies/chs/effective_bending.cso.py',
        inputs: {
          outside_diameter: 168.3,
          wall_thickness: 8,
          manufacturing_process: 1,
          steel_grade: 355,
        },
      },
      {
        label: 'CHS eff bending cold-formed Class 4 long shell S460MH',
        source:
          'standards/en1993/gen1/cen/assemblies/chs/effective_bending.cso.py',
        inputs: {
          outside_diameter: 508.0,
          wall_thickness: 5,
          manufacturing_process: 2,
          steel_grade: 460,
          delivery_condition: 3,
          shell_length: 6000,
        },
      },
      // CHS compression capacity
      {
        label: 'CHS compression hot-finished S460NH (curve a0, CEN)',
        source: 'standards/en1993/gen1/cen/assemblies/chs/compression.cso.py',
        inputs: {
          outside_diameter: 219.1,
          wall_thickness: 10,
          manufacturing_process: 1,
          steel_grade: 460,
          delivery_condition: 2,
          gamma_m1: 1.0,
          buckling_length: 4500,
        },
      },
      {
        label:
          'CHS compression cold-formed Class 4 S355 (curve c, gamma_M1,sh)',
        source: 'standards/en1993/gen1/cen/assemblies/chs/compression.cso.py',
        inputs: {
          outside_diameter: 508.0,
          wall_thickness: 5,
          manufacturing_process: 2,
          steel_grade: 355,
          delivery_condition: 1,
          gamma_m1_shell: 1.1,
          buckling_length: 6000,
        },
      },
      // SHS properties (EN 10210 & EN 10219 all 3 thickness steps)
      {
        label: 'SHS properties hot-finished t > 40mm (EN 10210-2)',
        source: 'standards/en1993/gen1/cen/assemblies/shs/properties.cso.py',
        inputs: {
          section_depth: 300,
          wall_thickness: 50,
          manufacturing_process: 1,
        },
      },
      {
        label: 'SHS properties cold-formed t <= 6mm (EN 10219-2)',
        source: 'standards/en1993/gen1/cen/assemblies/shs/properties.cso.py',
        inputs: {
          section_depth: 100,
          wall_thickness: 5,
          manufacturing_process: 2,
        },
      },
      {
        label: 'SHS properties cold-formed 6 < t <= 10mm (EN 10219-2)',
        source: 'standards/en1993/gen1/cen/assemblies/shs/properties.cso.py',
        inputs: {
          section_depth: 150,
          wall_thickness: 8,
          manufacturing_process: 2,
        },
      },
      {
        label: 'SHS properties cold-formed t > 10mm (EN 10219-2)',
        source: 'standards/en1993/gen1/cen/assemblies/shs/properties.cso.py',
        inputs: {
          section_depth: 250,
          wall_thickness: 16,
          manufacturing_process: 2,
        },
      },
      // SHS effective compression (Class 1/2/3/4, EN 10210 & EN 10219)
      {
        label: 'SHS eff compression hot-finished Class 1 S275',
        source:
          'standards/en1993/gen1/cen/assemblies/shs/effective_compression.cso.py',
        inputs: {
          section_depth: 150,
          wall_thickness: 8,
          manufacturing_process: 1,
          steel_grade: 275,
        },
      },
      {
        label: 'SHS eff compression cold-formed Class 2 S355',
        source:
          'standards/en1993/gen1/cen/assemblies/shs/effective_compression.cso.py',
        inputs: {
          section_depth: 160,
          wall_thickness: 5,
          manufacturing_process: 2,
          steel_grade: 355,
        },
      },
      {
        label: 'SHS eff compression hot-finished Class 3 S355',
        source:
          'standards/en1993/gen1/cen/assemblies/shs/effective_compression.cso.py',
        inputs: {
          section_depth: 180,
          wall_thickness: 5,
          manufacturing_process: 1,
          steel_grade: 355,
        },
      },
      {
        label: 'SHS eff compression cold-formed Class 4 S460NH',
        source:
          'standards/en1993/gen1/cen/assemblies/shs/effective_compression.cso.py',
        inputs: {
          section_depth: 300,
          wall_thickness: 6,
          manufacturing_process: 2,
          steel_grade: 460,
          delivery_condition: 2,
        },
      },
      // SHS effective bending
      {
        label: 'SHS eff bending hot-finished Class 1',
        source:
          'standards/en1993/gen1/cen/assemblies/shs/effective_bending.cso.py',
        inputs: {
          section_depth: 200,
          wall_thickness: 10,
          manufacturing_process: 1,
          steel_grade: 355,
        },
      },
      {
        label: 'SHS eff bending cold-formed Class 4',
        source:
          'standards/en1993/gen1/cen/assemblies/shs/effective_bending.cso.py',
        inputs: {
          section_depth: 300,
          wall_thickness: 6,
          manufacturing_process: 2,
          steel_grade: 355,
        },
      },
      // SHS compression capacity
      {
        label: 'SHS compression hot-finished S460NH (curve a0)',
        source: 'standards/en1993/gen1/cen/assemblies/shs/compression.cso.py',
        inputs: {
          section_depth: 200,
          wall_thickness: 10,
          manufacturing_process: 1,
          steel_grade: 460,
          delivery_condition: 2,
          buckling_length: 4500,
        },
      },
      {
        label:
          'SHS compression cold-formed Class 4 S355 (curve c, gamma_M1=1.1)',
        source: 'standards/en1993/gen1/cen/assemblies/shs/compression.cso.py',
        inputs: {
          section_depth: 300,
          wall_thickness: 6,
          manufacturing_process: 2,
          steel_grade: 355,
          gamma_m1: 1.1,
          buckling_length: 5000,
        },
      },
      // RHS properties (EN 10210 & EN 10219 all 3 thickness steps)
      {
        label: 'RHS properties hot-finished t > 40mm (EN 10210-2)',
        source: 'standards/en1993/gen1/cen/assemblies/rhs/properties.cso.py',
        inputs: {
          section_depth: 350,
          section_width: 250,
          wall_thickness: 50,
          manufacturing_process: 1,
        },
      },
      {
        label: 'RHS properties cold-formed t <= 6mm (EN 10219-2)',
        source: 'standards/en1993/gen1/cen/assemblies/rhs/properties.cso.py',
        inputs: {
          section_depth: 120,
          section_width: 80,
          wall_thickness: 5,
          manufacturing_process: 2,
        },
      },
      {
        label: 'RHS properties cold-formed 6 < t <= 10mm (EN 10219-2)',
        source: 'standards/en1993/gen1/cen/assemblies/rhs/properties.cso.py',
        inputs: {
          section_depth: 200,
          section_width: 100,
          wall_thickness: 8,
          manufacturing_process: 2,
        },
      },
      {
        label: 'RHS properties cold-formed t > 10mm (EN 10219-2)',
        source: 'standards/en1993/gen1/cen/assemblies/rhs/properties.cso.py',
        inputs: {
          section_depth: 300,
          section_width: 200,
          wall_thickness: 16,
          manufacturing_process: 2,
        },
      },
      // RHS effective compression (Class 1/2/3/4)
      {
        label: 'RHS eff compression hot-finished Class 1 S275',
        source:
          'standards/en1993/gen1/cen/assemblies/rhs/effective_compression.cso.py',
        inputs: {
          section_depth: 200,
          section_width: 100,
          wall_thickness: 10,
          manufacturing_process: 1,
          steel_grade: 275,
        },
      },
      {
        label: 'RHS eff compression cold-formed Class 4 S420MH',
        source:
          'standards/en1993/gen1/cen/assemblies/rhs/effective_compression.cso.py',
        inputs: {
          section_depth: 350,
          section_width: 250,
          wall_thickness: 6,
          manufacturing_process: 2,
          steel_grade: 420,
          delivery_condition: 3,
        },
      },
      // RHS effective bending (Class 1/2/3/4 including web-governed and flange-governed)
      {
        label: 'RHS eff bending hot-finished Class 1',
        source:
          'standards/en1993/gen1/cen/assemblies/rhs/effective_bending.cso.py',
        inputs: {
          section_depth: 200,
          section_width: 100,
          wall_thickness: 10,
          manufacturing_process: 1,
          steel_grade: 355,
        },
      },
      {
        label: 'RHS eff bending cold-formed Class 4 slender flange & web',
        source:
          'standards/en1993/gen1/cen/assemblies/rhs/effective_bending.cso.py',
        inputs: {
          section_depth: 400,
          section_width: 260,
          wall_thickness: 5,
          manufacturing_process: 2,
          steel_grade: 355,
        },
      },
      // RHS compression capacity
      {
        label: 'RHS compression hot-finished S460NH (curve a0)',
        source: 'standards/en1993/gen1/cen/assemblies/rhs/compression.cso.py',
        inputs: {
          section_depth: 250,
          section_width: 150,
          wall_thickness: 12.5,
          manufacturing_process: 1,
          steel_grade: 460,
          delivery_condition: 2,
          buckling_length_y: 6000,
          buckling_length_z: 3500,
        },
      },
      {
        label:
          'RHS compression cold-formed Class 4 S355 (curve c, gamma_M1=1.1)',
        source: 'standards/en1993/gen1/cen/assemblies/rhs/compression.cso.py',
        inputs: {
          section_depth: 350,
          section_width: 250,
          wall_thickness: 6,
          manufacturing_process: 2,
          steel_grade: 355,
          gamma_m1: 1.1,
          buckling_length_y: 5000,
          buckling_length_z: 5000,
        },
      },
    ];

    for (const tc of validCases) {
      const outcome = verifyCase(
        tc.source,
        tc.inputs ?? {},
        tc.needsProjectRoot ?? true,
      );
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

  test('invalid-input bounds, Literal choices, and assert guards reject cleanly', () => {
    const invalidCases: {
      label: string;
      source: string;
      needsProjectRoot?: boolean;
      inputs: Record<string, number>;
    }[] = [
      {
        label: 'EHS major < minor rejected',
        source: 'standards/en1993/gen1/cen/assemblies/ehs/properties.cso.py',
        needsProjectRoot: false,
        inputs: { major_outer_diameter: 120, minor_outer_diameter: 150 },
      },
      {
        label: 'EHS b <= 2t rejected',
        source: 'standards/en1993/gen1/cen/assemblies/ehs/properties.cso.py',
        needsProjectRoot: false,
        inputs: {
          major_outer_diameter: 200,
          minor_outer_diameter: 20,
          wall_thickness: 10,
        },
      },
      {
        label: 'CHS t >= d/2 rejected',
        source: 'standards/en1993/gen1/cen/assemblies/chs/properties.cso.py',
        needsProjectRoot: false,
        inputs: { outside_diameter: 40, wall_thickness: 20 },
      },
      {
        label: 'CHS cold-formed t > 40mm rejected',
        source:
          'standards/en1993/gen1/cen/assemblies/chs/effective_compression.cso.py',
        inputs: {
          outside_diameter: 300,
          wall_thickness: 45,
          manufacturing_process: 2,
        },
      },
      {
        label: 'CHS hot-finished TMCP delivery rejected',
        source: 'standards/en1993/gen1/cen/assemblies/chs/compression.cso.py',
        inputs: { manufacturing_process: 1, delivery_condition: 3 },
      },
      {
        label: 'CHS invalid fabrication quality rejected',
        source:
          'standards/en1993/gen1/cen/assemblies/chs/effective_bending.cso.py',
        inputs: { fabrication_quality: 20 },
      },
      {
        label: 'SHS cold-formed t > 40mm rejected',
        source: 'standards/en1993/gen1/cen/assemblies/shs/properties.cso.py',
        inputs: {
          section_depth: 300,
          wall_thickness: 45,
          manufacturing_process: 2,
        },
      },
      {
        label: 'SHS hot-finished h <= 4t rejected',
        source: 'standards/en1993/gen1/cen/assemblies/shs/properties.cso.py',
        inputs: {
          section_depth: 40,
          wall_thickness: 10,
          manufacturing_process: 1,
        },
      },
      {
        label: 'SHS cold-formed t=8 h <= 5t rejected',
        source: 'standards/en1993/gen1/cen/assemblies/shs/properties.cso.py',
        inputs: {
          section_depth: 40,
          wall_thickness: 8,
          manufacturing_process: 2,
        },
      },
      {
        label: 'SHS cold-formed t=12 h <= 6t rejected',
        source: 'standards/en1993/gen1/cen/assemblies/shs/properties.cso.py',
        inputs: {
          section_depth: 72,
          wall_thickness: 12,
          manufacturing_process: 2,
        },
      },
      {
        label: 'SHS non-alloy S460 rejected',
        source: 'standards/en1993/gen1/cen/assemblies/shs/compression.cso.py',
        inputs: { steel_grade: 460, delivery_condition: 1 },
      },
      {
        label: 'RHS cold-formed t > 40mm rejected',
        source: 'standards/en1993/gen1/cen/assemblies/rhs/properties.cso.py',
        inputs: {
          section_depth: 350,
          section_width: 300,
          wall_thickness: 45,
          manufacturing_process: 2,
        },
      },
      {
        label: 'RHS cold-formed b <= 6t (t > 10) rejected',
        source: 'standards/en1993/gen1/cen/assemblies/rhs/properties.cso.py',
        inputs: {
          section_depth: 200,
          section_width: 72,
          wall_thickness: 12,
          manufacturing_process: 2,
        },
      },
      {
        label: 'RHS zero buckling length rejected',
        source: 'standards/en1993/gen1/cen/assemblies/rhs/compression.cso.py',
        inputs: { buckling_length_z: 0 },
      },
    ];

    for (const tc of invalidCases) {
      const outcome = verifyCase(
        tc.source,
        tc.inputs,
        tc.needsProjectRoot ?? true,
      );
      expect(outcome.status, `${tc.label} should reject`).not.toBe(0);
      expect(outcome.parsed.ok, `${tc.label} should report ok=false`).toBe(
        false,
      );
    }
  }, 120_000);

  test('non-duplicative physics invariants hold across CHS, SHS, RHS, and EHS', () => {
    const invariantScript = `
import math
import sys

sys.path.insert(0, ${JSON.stringify(workCalcs)})

from _cso_bindings.standards.en1993.gen1.cen.assemblies.ehs.properties import calculate as ehs_props
from _cso_bindings.standards.en1993.gen1.cen.assemblies.chs.properties import calculate as chs_props
from _cso_bindings.standards.en1993.gen1.cen.assemblies.chs.effective_compression import calculate as chs_eff_c
from _cso_bindings.standards.en1993.gen1.cen.assemblies.chs.effective_bending import calculate as chs_eff_b
from _cso_bindings.standards.en1993.gen1.cen.assemblies.chs.compression import calculate as chs_comp
from _cso_bindings.standards.en1993.gen1.cen.assemblies.shs.properties import calculate as shs_props
from _cso_bindings.standards.en1993.gen1.cen.assemblies.shs.effective_compression import calculate as shs_eff_c
from _cso_bindings.standards.en1993.gen1.cen.assemblies.shs.effective_bending import calculate as shs_eff_b
from _cso_bindings.standards.en1993.gen1.cen.assemblies.shs.compression import calculate as shs_comp
from _cso_bindings.standards.en1993.gen1.cen.assemblies.rhs.properties import calculate as rhs_props
from _cso_bindings.standards.en1993.gen1.cen.assemblies.rhs.effective_compression import calculate as rhs_eff_c
from _cso_bindings.standards.en1993.gen1.cen.assemblies.rhs.effective_bending import calculate as rhs_eff_b
from _cso_bindings.standards.en1993.gen1.cen.assemblies.rhs.compression import calculate as rhs_comp

# 1. Degenerate symmetry: RHS(h = b) == SHS(h) across both EN 10210 & EN 10219 and Class 1 & Class 4
for proc in (1, 2):
    for h, t in ((100.0, 5.0), (200.0, 10.0), (300.0, 6.0)):
        s_p = shs_props(section_depth=h, wall_thickness=t, manufacturing_process=proc)
        r_p = rhs_props(section_depth=h, section_width=h, wall_thickness=t, manufacturing_process=proc)
        for key in (
            "inner_corner_radius",
            "outer_corner_radius",
            "area",
            "mass_per_metre",
            "surface_area_per_metre",
            "web_slenderness_ratio",
            "flange_slenderness_ratio",
            "second_moment_y",
            "second_moment_z",
            "radius_of_gyration_y",
            "radius_of_gyration_z",
            "elastic_modulus_y",
            "elastic_modulus_z",
            "plastic_modulus_y",
            "plastic_modulus_z",
            "torsional_constant",
            "torsional_modulus",
            "shear_area_y",
            "shear_area_z",
        ):
            assert math.isclose(r_p[key], s_p[key], rel_tol=1e-12), f"RHS==SHS props mismatch on {key}"

        s_ec = shs_eff_c(section_depth=h, wall_thickness=t, manufacturing_process=proc)
        r_ec = rhs_eff_c(section_depth=h, section_width=h, wall_thickness=t, manufacturing_process=proc)
        assert r_ec["section_class"] == s_ec["section_class"]
        assert math.isclose(r_ec["effective_area"], s_ec["effective_area"], rel_tol=1e-12)

        s_eb = shs_eff_b(section_depth=h, wall_thickness=t, manufacturing_process=proc)
        r_eb = rhs_eff_b(section_depth=h, section_width=h, wall_thickness=t, manufacturing_process=proc)
        assert r_eb["section_class"] == s_eb["section_class"]
        for key in ("effective_area", "neutral_axis_shift", "effective_second_moment_y", "effective_modulus_y"):
            assert math.isclose(r_eb[key], s_eb[key], rel_tol=1e-12, abs_tol=1e-12), f"RHS==SHS eff_b mismatch on {key}"

        s_c = shs_comp(section_depth=h, wall_thickness=t, manufacturing_process=proc, buckling_length=4000.0)
        r_c = rhs_comp(
            section_depth=h,
            section_width=h,
            wall_thickness=t,
            manufacturing_process=proc,
            buckling_length_y=4000.0,
            buckling_length_z=4000.0,
        )
        for key in (
            "compression_resistance",
            "torsional_buckling_resistance",
            "buckling_resistance",
            "governing_compression_resistance",
        ):
            assert math.isclose(r_c[key], s_c[key], rel_tol=1e-12), f"RHS==SHS comp mismatch on {key}"
        assert math.isclose(r_c["buckling_resistance_y"], s_c["flexural_buckling_resistance"], rel_tol=1e-12)
        assert math.isclose(r_c["buckling_resistance_z"], s_c["flexural_buckling_resistance"], rel_tol=1e-12)

# 2. Degenerate symmetry: EHS(h = b = d) == CHS(d) for exact geometric properties
for d, t in ((168.3, 6.3), (300.0, 10.0)):
    e_p = ehs_props(major_outer_diameter=d, minor_outer_diameter=d, wall_thickness=t)
    c_p = chs_props(outside_diameter=d, wall_thickness=t)
    for key in (
        "area",
        "mass_per_metre",
        "surface_area_per_metre",
        "second_moment_y",
        "second_moment_z",
        "radius_of_gyration_y",
        "radius_of_gyration_z",
        "elastic_modulus_y",
        "elastic_modulus_z",
        "plastic_modulus_y",
        "plastic_modulus_z",
    ):
        assert math.isclose(e_p[key], c_p[key], rel_tol=1e-12), f"EHS==CHS mismatch on {key}"

# 3. Cross-section physical bounds (W_pl >= W_el, I_y >= I_z for h >= b, shear area partitioning)
for proc in (1, 2):
    rp = rhs_props(section_depth=250.0, section_width=150.0, wall_thickness=10.0, manufacturing_process=proc)
    assert rp["plastic_modulus_y"] > rp["elastic_modulus_y"] > 0
    assert rp["plastic_modulus_z"] > rp["elastic_modulus_z"] > 0
    assert rp["second_moment_y"] > rp["second_moment_z"] > 0
    assert math.isclose(rp["shear_area_y"] + rp["shear_area_z"], rp["area"], rel_tol=1e-12)

cp = chs_props(outside_diameter=219.1, wall_thickness=8.0)
assert cp["plastic_modulus_y"] > cp["elastic_modulus_y"] > 0
assert 0 < cp["shear_area_z"] < cp["area"]

# 4. Effective area and modulus bounds: A_eff <= A, W_eff <= W_el, Class 1-3 unreduced, Class 4 reduced
for proc in (1, 2):
    # Class 1 vs Class 4 SHS
    c1 = shs_eff_c(section_depth=150.0, wall_thickness=10.0, manufacturing_process=proc)
    c4 = shs_eff_c(section_depth=320.0, wall_thickness=5.0, manufacturing_process=proc)
    assert c1["section_class"] < 4 and math.isclose(c1["effective_area"], c1["area"], rel_tol=1e-12)
    assert c4["section_class"] == 4 and 0 < c4["effective_area"] < c4["area"]

    b1 = shs_eff_b(section_depth=150.0, wall_thickness=10.0, manufacturing_process=proc)
    b4 = shs_eff_b(section_depth=320.0, wall_thickness=5.0, manufacturing_process=proc)
    assert b1["section_class"] < 4 and b1["neutral_axis_shift"] == 0.0
    assert math.isclose(b1["effective_modulus_y"], b1["elastic_modulus_y"], rel_tol=1e-12)
    assert b4["section_class"] == 4 and b4["neutral_axis_shift"] > 0.0
    assert 0 < b4["effective_modulus_y"] < b4["elastic_modulus_y"]

# CHS Class 4 shell buckling: A_eff <= A, non-decreasing in fabrication quality Q_wk
prev_aeff = 0.0
for q in (16, 25, 40):
    res = chs_eff_c(outside_diameter=508.0, wall_thickness=5.0, shell_length=4000.0, fabrication_quality=q)
    assert res["section_class"] == 4
    assert 0 < res["effective_area"] <= res["area"]
    assert res["effective_area"] >= prev_aeff
    prev_aeff = res["effective_area"]

# 5. Compression resistance bounds & monotonicity in buckling length L_cr (both EN 10210 & EN 10219)
for proc in (1, 2):
    prev_chs = float("inf")
    prev_shs = float("inf")
    prev_rhs = float("inf")
    for length in (1000.0, 3000.0, 6000.0, 12000.0):
        cc = chs_comp(outside_diameter=168.3, wall_thickness=6.3, manufacturing_process=proc, buckling_length=length)
        sc = shs_comp(section_depth=200.0, wall_thickness=10.0, manufacturing_process=proc, buckling_length=length)
        rc = rhs_comp(
            section_depth=200.0,
            section_width=100.0,
            wall_thickness=10.0,
            manufacturing_process=proc,
            buckling_length_y=length,
            buckling_length_z=length,
        )
        for res in (cc, sc, rc):
            assert res["buckling_resistance"] <= res["compression_resistance"] + 1e-9
            assert res["governing_compression_resistance"] <= res["compression_resistance"] + 1e-9
            assert res["governing_compression_resistance"] <= res["buckling_resistance"] + 1e-9
        assert cc["buckling_resistance"] <= prev_chs
        assert sc["buckling_resistance"] <= prev_shs
        assert rc["buckling_resistance"] <= prev_rhs
        prev_chs = cc["buckling_resistance"]
        prev_shs = sc["buckling_resistance"]
        prev_rhs = rc["buckling_resistance"]

# 6. Buckling curve ordering: hot-finished S460 (a0) < hot-finished S355 (a) < cold-formed S355 (c)
for fn, kwargs in (
    (chs_comp, {"outside_diameter": 168.3, "wall_thickness": 6.3, "buckling_length": 4000.0}),
    (shs_comp, {"section_depth": 200.0, "wall_thickness": 10.0, "buckling_length": 4000.0}),
    (rhs_comp, {"section_depth": 200.0, "section_width": 100.0, "wall_thickness": 10.0, "buckling_length_y": 4000.0, "buckling_length_z": 4000.0}),
):
    hf_460 = fn(**kwargs, manufacturing_process=1, steel_grade=460, delivery_condition=2)
    hf_355 = fn(**kwargs, manufacturing_process=1, steel_grade=355, delivery_condition=1)
    cf_355 = fn(**kwargs, manufacturing_process=2, steel_grade=355, delivery_condition=1)
    assert hf_460["imperfection_factor"] < hf_355["imperfection_factor"] < cf_355["imperfection_factor"]
    assert hf_355["buckling_resistance"] > cf_355["buckling_resistance"]

# 7. Class 4 CHS: N_Rd <= min(N_c,Rd, N_b,Rd) with separate local shell N_sh,Rd (gamma_M1,sh) vs global N_b,Rd (gamma_M1)
chs_c4_short = chs_comp(outside_diameter=508.0, wall_thickness=5.0, buckling_length=500.0)
assert chs_c4_short["section_class"] == 4
assert math.isclose(chs_c4_short["compression_resistance"], chs_c4_short["shell_buckling_resistance"], rel_tol=1e-12)
assert chs_c4_short["shell_buckling_resistance"] < chs_c4_short["buckling_resistance"]
assert math.isclose(chs_c4_short["governing_compression_resistance"], chs_c4_short["shell_buckling_resistance"], rel_tol=1e-12)

chs_c4_long = chs_comp(outside_diameter=508.0, wall_thickness=5.0, buckling_length=12000.0)
assert chs_c4_long["section_class"] == 4
assert math.isclose(chs_c4_long["compression_resistance"], chs_c4_long["shell_buckling_resistance"], rel_tol=1e-12)
assert chs_c4_long["buckling_resistance"] < chs_c4_long["shell_buckling_resistance"]
assert math.isclose(chs_c4_long["governing_compression_resistance"], chs_c4_long["buckling_resistance"], rel_tol=1e-12)

# 8. Class 4 CHS pure bending Eq. (D.17) squash limit (lambda_x0 = 0.30) & exact 1/sqrt(3(1-nu^2))
chs_b4_d17 = chs_eff_b(outside_diameter=323.9, wall_thickness=5.0, steel_grade=355, shell_length=4000.0, fabrication_quality=16, boundary_condition_factor=1)
chs_c4_d17 = chs_eff_c(outside_diameter=323.9, wall_thickness=5.0, steel_grade=355, shell_length=4000.0, fabrication_quality=16, boundary_condition_factor=1)
assert chs_b4_d17["section_class"] == 4 and chs_c4_d17["section_class"] == 4
assert chs_b4_d17["buckling_reduction_factor"] > chs_c4_d17["shell_buckling_reduction_factor"]
assert math.isclose(chs_b4_d17["buckling_reduction_factor"], 0.931068, rel_tol=1e-5)
assert math.isclose(chs_b4_d17["effective_modulus_y"], 366185.17, rel_tol=1e-5)
assert math.isclose(chs_c4_d17["shell_buckling_reduction_factor"], 0.868030, rel_tol=1e-5)
`;

    const res = spawnSync(python, ['-c', invariantScript], {
      cwd: tempDir,
      encoding: 'utf8',
    });
    expect(res.status, `${res.stdout}\n${res.stderr}`).toBe(0);
  }, 60_000);
});

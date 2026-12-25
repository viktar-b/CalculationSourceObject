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

const OPEN_PROFILE_MODULES = [
  {
    source:
      'standards/en1993/gen1/cen/assemblies/hot_rolled_i/properties.cso.py',
    composed: true,
  },
  {
    source:
      'standards/en1993/gen1/cen/assemblies/hot_rolled_i/effective_compression.cso.py',
    composed: true,
  },
  {
    source:
      'standards/en1993/gen1/cen/assemblies/hot_rolled_i/effective_bending.cso.py',
    composed: true,
  },
  {
    source:
      'standards/en1993/gen1/cen/assemblies/hot_rolled_i/compression.cso.py',
    composed: true,
  },
  {
    source: 'standards/en1993/gen1/cen/assemblies/hot_rolled_i/summary.cso.py',
    composed: true,
  },
  {
    source: 'standards/en1993/gen1/cen/assemblies/pfc/properties.cso.py',
    composed: true,
  },
  {
    source:
      'standards/en1993/gen1/cen/assemblies/pfc/effective_compression.cso.py',
    composed: true,
  },
  {
    source: 'standards/en1993/gen1/cen/assemblies/pfc/effective_bending.cso.py',
    composed: true,
  },
  {
    source: 'standards/en1993/gen1/cen/assemblies/pfc/compression.cso.py',
    composed: true,
  },
  {
    source:
      'standards/en1993/gen1/cen/assemblies/tee_split_from_i/properties.cso.py',
    composed: true,
  },
  {
    source:
      'standards/en1993/gen1/cen/assemblies/tee_split_from_i/effective_compression.cso.py',
    composed: true,
  },
  {
    source:
      'standards/en1993/gen1/cen/assemblies/tee_split_from_i/effective_bending.cso.py',
    composed: true,
  },
  {
    source:
      'standards/en1993/gen1/cen/assemblies/tee_split_from_i/compression.cso.py',
    composed: true,
  },
  {
    source:
      'standards/en1993/gen1/cen/assemblies/equal_leg_angle/properties.cso.py',
    composed: true,
  },
  {
    source:
      'standards/en1993/gen1/cen/assemblies/equal_leg_angle/effective_compression.cso.py',
    composed: true,
  },
  {
    source:
      'standards/en1993/gen1/cen/assemblies/equal_leg_angle/effective_bending.cso.py',
    composed: true,
  },
  {
    source:
      'standards/en1993/gen1/cen/assemblies/equal_leg_angle/compression.cso.py',
    composed: true,
  },
  {
    source:
      'standards/en1993/gen1/cen/assemblies/back_to_back_equal_angles/properties.cso.py',
    composed: true,
  },
  {
    source:
      'standards/en1993/gen1/cen/assemblies/back_to_back_equal_angles/effective_compression.cso.py',
    composed: true,
  },
  {
    source:
      'standards/en1993/gen1/cen/assemblies/back_to_back_equal_angles/effective_bending.cso.py',
    composed: true,
  },
  {
    source:
      'standards/en1993/gen1/cen/assemblies/back_to_back_equal_angles/compression.cso.py',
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

beforeAll(() => {
  tempDir = mkdtempSync(join(tmpdir(), 'cso-en1993-open-profiles-'));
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

describe('EN 1993 open rolled profiles compile-first and invariant checks', () => {
  test('bindings check and strict lint pass across all 21 migrated open-profile modules', () => {
    const bindingsCheck = runCso(['bindings', workCalcs, '--check']);
    expect(bindingsCheck.status, bindingsCheck.stderr).toBe(0);

    for (const mod of OPEN_PROFILE_MODULES) {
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
      expect(payload.ok, mod.source).toBe(true);
      expect(payload.counts.error, mod.source).toBe(0);
      expect(payload.counts.warning, mod.source).toBe(0);
    }
  }, 90_000);

  test('multi-branch cso verify passes across representative branches of all 5 open-profile families', () => {
    const validCases: {
      label: string;
      source: string;
      composed?: boolean;
      inputs?: Record<string, number>;
    }[] = [
      // hot_rolled_i
      {
        label: 'hot_rolled_i properties default',
        source:
          'standards/en1993/gen1/cen/assemblies/hot_rolled_i/properties.cso.py',
      },
      {
        label: 'hot_rolled_i summary UK NA S355',
        source:
          'standards/en1993/gen1/cen/assemblies/hot_rolled_i/summary.cso.py',
        composed: true,
        inputs: { steel_grade: 355, en10025_part: 2, national_annex: 1 },
      },
      {
        label: 'hot_rolled_i summary CEN S460 EN 10025-4',
        source:
          'standards/en1993/gen1/cen/assemblies/hot_rolled_i/summary.cso.py',
        composed: true,
        inputs: { steel_grade: 460, en10025_part: 4, national_annex: 2 },
      },
      {
        label: 'hot_rolled_i eff_comp Class 1 S275',
        source:
          'standards/en1993/gen1/cen/assemblies/hot_rolled_i/effective_compression.cso.py',
        composed: true,
        inputs: {
          section_depth: 254,
          section_width: 254,
          web_thickness: 14.2,
          flange_thickness: 22.0,
          root_radius: 12.7,
          steel_grade: 275,
        },
      },
      {
        label: 'hot_rolled_i eff_comp Class 2/3 web S355',
        source:
          'standards/en1993/gen1/cen/assemblies/hot_rolled_i/effective_compression.cso.py',
        composed: true,
        inputs: {
          section_depth: 457,
          section_width: 191,
          web_thickness: 10.5,
          flange_thickness: 17.7,
          root_radius: 10.2,
          steel_grade: 355,
        },
      },
      {
        label: 'hot_rolled_i eff_comp Class 4 slender web & flange S460',
        source:
          'standards/en1993/gen1/cen/assemblies/hot_rolled_i/effective_compression.cso.py',
        composed: true,
        inputs: {
          section_depth: 900,
          section_width: 420,
          web_thickness: 14.0,
          flange_thickness: 12.0,
          root_radius: 18.0,
          steel_grade: 460,
          en10025_part: 3,
        },
      },
      {
        label: 'hot_rolled_i eff_bend Class 1 S275',
        source:
          'standards/en1993/gen1/cen/assemblies/hot_rolled_i/effective_bending.cso.py',
        composed: true,
        inputs: {
          section_depth: 305,
          section_width: 165,
          web_thickness: 8.0,
          flange_thickness: 13.7,
          root_radius: 8.9,
          steel_grade: 275,
        },
      },
      {
        label: 'hot_rolled_i eff_bend Class 4 slender flange & web S460',
        source:
          'standards/en1993/gen1/cen/assemblies/hot_rolled_i/effective_bending.cso.py',
        composed: true,
        inputs: {
          section_depth: 1200,
          section_width: 450,
          web_thickness: 9.0,
          flange_thickness: 12.0,
          root_radius: 15.0,
          steel_grade: 460,
          en10025_part: 3,
        },
      },
      {
        label: 'hot_rolled_i compression deep h/b>1.2 t_f<=40 S355',
        source:
          'standards/en1993/gen1/cen/assemblies/hot_rolled_i/compression.cso.py',
        composed: true,
        inputs: {
          section_depth: 457,
          section_width: 191,
          web_thickness: 9.0,
          flange_thickness: 14.5,
          root_radius: 10.2,
          steel_grade: 355,
        },
      },
      {
        label: 'hot_rolled_i compression wide h/b<=1.2 t_f>100 S460 CEN',
        source:
          'standards/en1993/gen1/cen/assemblies/hot_rolled_i/compression.cso.py',
        composed: true,
        inputs: {
          section_depth: 420,
          section_width: 400,
          web_thickness: 70.0,
          flange_thickness: 110.0,
          root_radius: 15.0,
          steel_grade: 460,
          en10025_part: 4,
          national_annex: 2,
        },
      },
      // pfc
      {
        label: 'pfc properties PNA inside web',
        source: 'standards/en1993/gen1/cen/assemblies/pfc/properties.cso.py',
        composed: true,
        inputs: {
          section_depth: 430,
          section_width: 100,
          web_thickness: 11,
          flange_thickness: 19,
          root_radius: 15,
        },
      },
      {
        label: 'pfc properties PNA in flanges',
        source: 'standards/en1993/gen1/cen/assemblies/pfc/properties.cso.py',
        composed: true,
        inputs: {
          section_depth: 150,
          section_width: 90,
          web_thickness: 6.5,
          flange_thickness: 12.0,
          root_radius: 12.0,
        },
      },
      {
        label: 'pfc eff_comp Class 4 slender web S460',
        source:
          'standards/en1993/gen1/cen/assemblies/pfc/effective_compression.cso.py',
        composed: true,
        inputs: {
          section_depth: 430,
          section_width: 100,
          web_thickness: 8.0,
          flange_thickness: 12.0,
          root_radius: 12.0,
          steel_grade: 460,
          en10025_part: 3,
        },
      },
      {
        label: 'pfc eff_bend Class 4 slender flange S460',
        source:
          'standards/en1993/gen1/cen/assemblies/pfc/effective_bending.cso.py',
        composed: true,
        inputs: {
          section_depth: 430,
          section_width: 180,
          web_thickness: 8.0,
          flange_thickness: 9.0,
          root_radius: 12.0,
          steel_grade: 460,
          en10025_part: 3,
        },
      },
      {
        label: 'pfc compression S355 CEN',
        source: 'standards/en1993/gen1/cen/assemblies/pfc/compression.cso.py',
        composed: true,
        inputs: { steel_grade: 355, national_annex: 2 },
      },
      // tee_split_from_i
      {
        label: 'tee properties PNA in web',
        source:
          'standards/en1993/gen1/cen/assemblies/tee_split_from_i/properties.cso.py',
        composed: true,
        inputs: {
          section_breadth: 150,
          section_depth: 320,
          web_thickness: 14,
          flange_thickness: 14,
          root_radius: 12,
        },
      },
      {
        label: 'tee properties PNA in flange',
        source:
          'standards/en1993/gen1/cen/assemblies/tee_split_from_i/properties.cso.py',
        composed: true,
        inputs: {
          section_breadth: 253,
          section_depth: 220,
          web_thickness: 10,
          flange_thickness: 22,
          root_radius: 15,
        },
      },
      {
        label: 'tee eff_comp Class 1 S275',
        source:
          'standards/en1993/gen1/cen/assemblies/tee_split_from_i/effective_compression.cso.py',
        composed: true,
        inputs: {
          section_breadth: 160,
          section_depth: 100,
          web_thickness: 14,
          flange_thickness: 16,
          root_radius: 10,
          steel_grade: 275,
        },
      },
      {
        label: 'tee eff_comp Class 4 S460',
        source:
          'standards/en1993/gen1/cen/assemblies/tee_split_from_i/effective_compression.cso.py',
        composed: true,
        inputs: { steel_grade: 460, en10025_part: 3 },
      },
      {
        label: 'tee eff_bend Class 4 stem and flange S460',
        source:
          'standards/en1993/gen1/cen/assemblies/tee_split_from_i/effective_bending.cso.py',
        composed: true,
        inputs: {
          section_breadth: 360,
          section_depth: 320,
          web_thickness: 8.0,
          flange_thickness: 10.0,
          root_radius: 12.0,
          steel_grade: 460,
          en10025_part: 3,
        },
      },
      {
        label: 'tee compression S355 UK NA',
        source:
          'standards/en1993/gen1/cen/assemblies/tee_split_from_i/compression.cso.py',
        composed: true,
        inputs: { steel_grade: 355, national_annex: 1 },
      },
      // equal_leg_angle
      {
        label: 'equal_leg_angle properties',
        source:
          'standards/en1993/gen1/cen/assemblies/equal_leg_angle/properties.cso.py',
      },
      {
        label: 'equal_leg_angle eff_comp Class 3 S275',
        source:
          'standards/en1993/gen1/cen/assemblies/equal_leg_angle/effective_compression.cso.py',
        composed: true,
        inputs: {
          side_length: 100,
          thickness: 12,
          root_radius: 12,
          toe_radius: 6,
          steel_grade: 275,
        },
      },
      {
        label: 'equal_leg_angle eff_comp Class 4 S460',
        source:
          'standards/en1993/gen1/cen/assemblies/equal_leg_angle/effective_compression.cso.py',
        composed: true,
        inputs: {
          side_length: 200,
          thickness: 10,
          root_radius: 16,
          toe_radius: 8,
          steel_grade: 460,
          en10025_part: 3,
        },
      },
      {
        label: 'equal_leg_angle eff_bend Class 4 S460',
        source:
          'standards/en1993/gen1/cen/assemblies/equal_leg_angle/effective_bending.cso.py',
        composed: true,
        inputs: {
          side_length: 200,
          thickness: 8,
          root_radius: 12,
          toe_radius: 6,
          steel_grade: 460,
          en10025_part: 3,
        },
      },
      {
        label: 'equal_leg_angle compression S355 CEN',
        source:
          'standards/en1993/gen1/cen/assemblies/equal_leg_angle/compression.cso.py',
        composed: true,
        inputs: { steel_grade: 355, national_annex: 2 },
      },
      // back_to_back_equal_angles
      {
        label: 'back_to_back properties with gap',
        source:
          'standards/en1993/gen1/cen/assemblies/back_to_back_equal_angles/properties.cso.py',
        inputs: { angle_spacing: 12.0 },
      },
      {
        label: 'back_to_back eff_comp Class 3 S275',
        source:
          'standards/en1993/gen1/cen/assemblies/back_to_back_equal_angles/effective_compression.cso.py',
        composed: true,
        inputs: {
          side_length: 80,
          thickness: 10,
          root_radius: 10,
          toe_radius: 5,
          steel_grade: 275,
        },
      },
      {
        label: 'back_to_back eff_comp Class 4 S460',
        source:
          'standards/en1993/gen1/cen/assemblies/back_to_back_equal_angles/effective_compression.cso.py',
        composed: true,
        inputs: {
          side_length: 150,
          thickness: 8,
          root_radius: 12,
          toe_radius: 6,
          angle_spacing: 10,
          steel_grade: 460,
          en10025_part: 3,
        },
      },
      {
        label: 'back_to_back eff_bend Class 4 S460',
        source:
          'standards/en1993/gen1/cen/assemblies/back_to_back_equal_angles/effective_bending.cso.py',
        composed: true,
        inputs: {
          side_length: 180,
          thickness: 8,
          root_radius: 12,
          toe_radius: 6,
          angle_spacing: 10,
          steel_grade: 460,
          en10025_part: 3,
        },
      },
      {
        label: 'back_to_back compression with gap S355',
        source:
          'standards/en1993/gen1/cen/assemblies/back_to_back_equal_angles/compression.cso.py',
        composed: true,
        inputs: { angle_spacing: 12.0, steel_grade: 355, national_annex: 1 },
      },
    ];

    for (const tc of validCases) {
      const outcome = verifyCase(tc.source, tc.inputs ?? {}, tc.composed);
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
      composed?: boolean;
      inputs: Record<string, number>;
      messageIncludes?: string;
    }[] = [
      {
        label: 'hot_rolled_i properties h <= 2*(t_f + r)',
        source:
          'standards/en1993/gen1/cen/assemblies/hot_rolled_i/properties.cso.py',
        inputs: { section_depth: 100, flange_thickness: 40, root_radius: 15 },
      },
      {
        label: 'hot_rolled_i compression Table 6.2 h/b>1.2 and t_f>100',
        source:
          'standards/en1993/gen1/cen/assemblies/hot_rolled_i/compression.cso.py',
        composed: true,
        inputs: {
          section_depth: 600,
          section_width: 300,
          flange_thickness: 110,
          web_thickness: 30,
          root_radius: 20,
        },
        messageIncludes: '2005 edition coverage boundary',
      },
      {
        label: 'hot_rolled_i summary invalid grade/part S420 EN 10025-2',
        source:
          'standards/en1993/gen1/cen/assemblies/hot_rolled_i/summary.cso.py',
        composed: true,
        inputs: { steel_grade: 420, en10025_part: 2 },
      },
      {
        label: 'pfc properties b <= t_w + r',
        source: 'standards/en1993/gen1/cen/assemblies/pfc/properties.cso.py',
        composed: true,
        inputs: { section_width: 20, web_thickness: 10, root_radius: 12 },
      },
      {
        label: 'pfc compression invalid national_annex choice',
        source: 'standards/en1993/gen1/cen/assemblies/pfc/compression.cso.py',
        composed: true,
        inputs: { national_annex: 3 },
      },
      {
        label: 'tee properties h <= t_f + r',
        source:
          'standards/en1993/gen1/cen/assemblies/tee_split_from_i/properties.cso.py',
        composed: true,
        inputs: { section_depth: 25, flange_thickness: 15, root_radius: 12 },
      },
      {
        label: 'tee eff_bending S235 under EN 10025-3',
        source:
          'standards/en1993/gen1/cen/assemblies/tee_split_from_i/effective_bending.cso.py',
        composed: true,
        inputs: { steel_grade: 235, en10025_part: 3 },
      },
      {
        label: 'equal_leg_angle properties r_toe > t',
        source:
          'standards/en1993/gen1/cen/assemblies/equal_leg_angle/properties.cso.py',
        inputs: { side_length: 100, thickness: 8, toe_radius: 10 },
      },
      {
        label: 'equal_leg_angle eff_comp thickness > 150',
        source:
          'standards/en1993/gen1/cen/assemblies/equal_leg_angle/effective_compression.cso.py',
        composed: true,
        inputs: { side_length: 400, thickness: 160 },
      },
      {
        label: 'back_to_back compression spacing > 3*t',
        source:
          'standards/en1993/gen1/cen/assemblies/back_to_back_equal_angles/compression.cso.py',
        composed: true,
        inputs: { thickness: 7, angle_spacing: 25 },
      },
    ];

    for (const tc of invalidCases) {
      const outcome = verifyCase(tc.source, tc.inputs, tc.composed);
      expect(outcome.status, `${tc.label} should reject`).not.toBe(0);
      expect(outcome.parsed.ok, `${tc.label} should report ok=false`).toBe(
        false,
      );
      if (tc.messageIncludes) {
        const text = outcome.parsed.diagnostics.map((d) => d.message).join(' ');
        expect(text, tc.label).toContain(tc.messageIncludes);
      }
    }
  }, 120_000);

  test('non-duplicative physics invariants hold across all 5 open-profile families', () => {
    const invariantScript = `
import math
import sys

sys.path.insert(0, ${JSON.stringify(workCalcs)})

from _cso_bindings.standards.en1993.gen1.cen.assemblies.hot_rolled_i.properties import calculate as i_props
from _cso_bindings.standards.en1993.gen1.cen.assemblies.hot_rolled_i.effective_compression import calculate as i_ec
from _cso_bindings.standards.en1993.gen1.cen.assemblies.hot_rolled_i.effective_bending import calculate as i_eb
from _cso_bindings.standards.en1993.gen1.cen.assemblies.hot_rolled_i.compression import calculate as i_comp
from _cso_bindings.standards.en1993.gen1.cen.assemblies.pfc.properties import calculate as pfc_props
from _cso_bindings.standards.en1993.gen1.cen.assemblies.pfc.effective_compression import calculate as pfc_ec
from _cso_bindings.standards.en1993.gen1.cen.assemblies.pfc.effective_bending import calculate as pfc_eb
from _cso_bindings.standards.en1993.gen1.cen.assemblies.pfc.compression import calculate as pfc_comp
from _cso_bindings.standards.en1993.gen1.cen.assemblies.tee_split_from_i.properties import calculate as tee_props
from _cso_bindings.standards.en1993.gen1.cen.assemblies.tee_split_from_i.effective_compression import calculate as tee_ec
from _cso_bindings.standards.en1993.gen1.cen.assemblies.tee_split_from_i.effective_bending import calculate as tee_eb
from _cso_bindings.standards.en1993.gen1.cen.assemblies.tee_split_from_i.compression import calculate as tee_comp
from _cso_bindings.standards.en1993.gen1.cen.assemblies.equal_leg_angle.properties import calculate as ang_props
from _cso_bindings.standards.en1993.gen1.cen.assemblies.equal_leg_angle.effective_compression import calculate as ang_ec
from _cso_bindings.standards.en1993.gen1.cen.assemblies.equal_leg_angle.effective_bending import calculate as ang_eb
from _cso_bindings.standards.en1993.gen1.cen.assemblies.equal_leg_angle.compression import calculate as ang_comp
from _cso_bindings.standards.en1993.gen1.cen.assemblies.back_to_back_equal_angles.properties import calculate as b2b_props
from _cso_bindings.standards.en1993.gen1.cen.assemblies.back_to_back_equal_angles.effective_compression import calculate as b2b_ec
from _cso_bindings.standards.en1993.gen1.cen.assemblies.back_to_back_equal_angles.effective_bending import calculate as b2b_eb
from _cso_bindings.standards.en1993.gen1.cen.assemblies.back_to_back_equal_angles.compression import calculate as b2b_comp

# 1. Section-property physical bounds: W_pl >= W_el > 0, 0 < A_v,z < A, I_T > 0, I_w > 0
for fn, kw in [
    (i_props, {}),
    (i_props, {"section_depth": 305.0, "section_width": 165.0, "web_thickness": 6.1, "flange_thickness": 10.2, "root_radius": 8.9}),
    (pfc_props, {}),
    (pfc_props, {"section_depth": 150.0, "section_width": 90.0, "web_thickness": 6.5, "flange_thickness": 12.0, "root_radius": 12.0}),
    (tee_props, {}),
    (tee_props, {"section_breadth": 253.0, "section_depth": 220.0, "web_thickness": 10.0, "flange_thickness": 22.0, "root_radius": 15.0}),
]:
    p = fn(**kw)
    assert p["plastic_modulus_y"] >= p["elastic_modulus_y"] > 0
    assert p["plastic_modulus_z"] >= p["elastic_modulus_z"] > 0
    assert 0 < p["shear_area_z"] < p["area"]
    assert p["torsional_constant"] > 0
    assert p["warping_constant"] > 0

# 2. Equal-leg angle and back-to-back exact geometric symmetry & spacing invariants
ang = ang_props(side_length=100.0, thickness=10.0, root_radius=12.0, toe_radius=6.0)
assert ang["second_moment_u"] > ang["second_moment_y"] > ang["second_moment_v"] > 0
assert 0 < ang["shear_area_z"] < ang["area"]
assert ang["torsional_constant"] > 0

prev_iz = 0.0
for gap in (0.0, 8.0, 20.0):
    b2b = b2b_props(side_length=100.0, thickness=10.0, root_radius=12.0, toe_radius=6.0, angle_spacing=gap)
    assert math.isclose(b2b["area"], 2.0 * ang["area"], rel_tol=1e-12)
    assert math.isclose(b2b["second_moment_y"], 2.0 * ang["second_moment_y"], rel_tol=1e-12)
    assert b2b["second_moment_z"] > prev_iz
    assert 0 < b2b["shear_area_z"] < b2b["area"]
    prev_iz = b2b["second_moment_z"]

# 3. Effective compression & bending bounds: A_eff <= A, I_eff <= I, W_eff <= W_el
for ec_fn, eb_fn, kw in [
    (i_ec, i_eb, {"section_depth": 1000.0, "section_width": 400.0, "web_thickness": 10.0, "flange_thickness": 12.0, "root_radius": 15.0, "steel_grade": 460, "en10025_part": 3}),
    (pfc_ec, pfc_eb, {"section_depth": 430.0, "section_width": 160.0, "web_thickness": 8.0, "flange_thickness": 10.0, "root_radius": 12.0, "steel_grade": 460, "en10025_part": 3}),
    (tee_ec, tee_eb, {"section_breadth": 320.0, "section_depth": 300.0, "web_thickness": 8.0, "flange_thickness": 10.0, "root_radius": 12.0, "steel_grade": 460, "en10025_part": 3}),
    (ang_ec, ang_eb, {"side_length": 200.0, "thickness": 8.0, "root_radius": 12.0, "toe_radius": 6.0, "steel_grade": 460, "en10025_part": 3}),
    (b2b_ec, b2b_eb, {"side_length": 180.0, "thickness": 8.0, "root_radius": 12.0, "toe_radius": 6.0, "steel_grade": 460, "en10025_part": 3}),
]:
    ec = ec_fn(**kw)
    assert ec["section_class"] in (1, 2, 3, 4)
    assert 0 < ec["effective_area"] <= ec["area"]
    assert 0 < ec["area_reduction_factor"] <= 1.0

    eb = eb_fn(**kw)
    assert eb["section_class"] in (1, 2, 3, 4)
    assert 0 < eb["effective_second_moment_y"] <= eb["second_moment_y"] + 1e-6
    assert 0 < eb["effective_modulus_y"] <= eb["elastic_modulus_y"] + 1e-6

# 4. Member buckling bounds (N_b,Rd <= N_c,Rd, 0 < chi <= 1) and monotonicity in L_cr
for comp_fn, length_keys, chi_keys in [
    (i_comp, ("buckling_length_y", "buckling_length_z", "buckling_length_t"), ("reduction_factor_y", "reduction_factor_z", "reduction_factor_t")),
    (pfc_comp, ("buckling_length_y", "buckling_length_z", "buckling_length_t"), ("reduction_factor_y", "reduction_factor_z", "reduction_factor_t", "reduction_factor_tf")),
    (tee_comp, ("buckling_length_y", "buckling_length_z", "buckling_length_t"), ("reduction_factor_y", "reduction_factor_z", "reduction_factor_t", "reduction_factor_tf")),
    (ang_comp, ("buckling_length_y", "buckling_length_u", "buckling_length_v", "buckling_length_t"), ("reduction_factor_u", "reduction_factor_v", "reduction_factor_tf", "reduction_factor_y")),
    (b2b_comp, ("buckling_length_y", "buckling_length_z", "buckling_length_t"), ("reduction_factor_y", "reduction_factor_z", "reduction_factor_tf")),
]:
    prev_nb = float("inf")
    for L in (500.0, 2000.0, 6000.0, 12000.0):
        res = comp_fn(**{k: L for k in length_keys})
        assert 0 < res["governing_buckling_resistance"] <= res["compression_resistance"] + 1e-9
        assert res["governing_buckling_resistance"] <= prev_nb + 1e-9
        for ck in chi_keys:
            assert 0 < res[ck] <= 1.0
        prev_nb = res["governing_buckling_resistance"]
`;

    const res = spawnSync(python, ['-c', invariantScript], {
      cwd: tempDir,
      encoding: 'utf8',
    });
    expect(res.status, `${res.stdout}\n${res.stderr}`).toBe(0);
  }, 60_000);
});

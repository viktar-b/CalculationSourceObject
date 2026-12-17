import { describe, expect, it } from 'vitest';
import {
  ArtifactPlanSchema,
  CalculationDefinitionSchema,
  evaluateArtifactPlan,
  sourceClosureHash,
  type ArtifactPlan,
} from '../src/index.ts';

const manifest = [{ moduleId: 'calc.cso.py', sha256: 'b'.repeat(64) }];
const baseDefinition = {
  version: '1' as const,
  function: 'calculate',
  fingerprint: 'a'.repeat(64),
  entryModuleId: 'calc.cso.py',
  entrySourceHash: 'b'.repeat(64),
  sourceManifest: manifest,
  sourceClosureHash: sourceClosureHash(manifest),
  outputs: [
    {
      name: 'out',
      numericType: 'int' as const,
      glyph: 'o_{x}',
      description: 'Output',
      unit: '',
    },
  ],
};

const basePlan: ArtifactPlan = {
  version: 1,
  title: 'Choice plan',
  sectionTitle: 'Choice',
  inputs: [
    {
      name: 'grade',
      numericType: 'int',
      glyph: 'g_{st}',
      description: 'Steel grade',
      unit: '',
      default: 355,
      defaultNumericKind: 'int',
      choices: [
        { value: 235, label: 'S235' },
        { value: 355, label: 'S355' },
      ],
    },
    {
      name: 'area',
      numericType: 'float',
      glyph: 'A_{sec}',
      description: 'Area',
      unit: 'mm^2',
      default: 10.0,
      defaultNumericKind: 'float',
    },
  ],
  items: [
    {
      kind: 'formula',
      name: 'force',
      numericType: 'float',
      glyph: 'N_{pl}',
      description: 'Force',
      unit: 'N',
      rootKey: 'r',
      nodes: [
        { key: 'a', mode: 'SYMBOL', name: 'grade' },
        { key: 'b', mode: 'SYMBOL', name: 'area' },
        {
          key: 'r',
          mode: 'FUNCTION',
          functionId: 'fg.multiply',
          args: ['a', 'b'],
        },
      ],
    },
  ],
  outputs: [{ name: 'force', symbol: 'force' }],
};

describe('choice input contracts and artifact evaluation', () => {
  it('accepts valid choice inputs and rejects empty, duplicate, wrong-kind, and out-of-domain defaults', () => {
    expect(ArtifactPlanSchema.safeParse(basePlan).success).toBe(true);
    expect(
      CalculationDefinitionSchema.safeParse({
        ...baseDefinition,
        inputs: basePlan.inputs,
      }).success,
    ).toBe(true);

    const invalidInputs = [
      { ...basePlan.inputs[0], choices: [] },
      {
        ...basePlan.inputs[0],
        choices: [{ value: 235 }, { value: 235 }],
      },
      {
        ...basePlan.inputs[0],
        choices: [{ value: 1.5 }],
      },
      {
        ...basePlan.inputs[0],
        choices: [{ value: -0 }],
      },
      {
        ...basePlan.inputs[0],
        default: 275,
      },
      {
        ...basePlan.inputs[0],
        choices: [{ value: 235, label: '' }],
      },
    ];
    for (const bad of invalidInputs) {
      expect(
        ArtifactPlanSchema.safeParse({
          ...basePlan,
          inputs: [bad, basePlan.inputs[1]],
        }).success,
      ).toBe(false);
    }

    const defResult = CalculationDefinitionSchema.safeParse({
      ...baseDefinition,
      inputs: [{ ...basePlan.inputs[0], default: 275 }],
    });
    expect(defResult.success).toBe(false);
    if (!defResult.success) {
      expect(
        defResult.error.issues.some(
          (issue) =>
            issue.code === 'custom' &&
            issue.params?.diagnosticCode === 'INVALID_DEFAULT_CHOICE',
        ),
      ).toBe(true);
    }
  });

  it('enforces choice membership in evaluateArtifactPlan', () => {
    const ok = evaluateArtifactPlan(basePlan, { grade: '235' });
    expect(ok.ok).toBe(true);
    if (ok.ok) expect(ok.outputs.force).toBe(2350);

    const bad = evaluateArtifactPlan(basePlan, { grade: '275' });
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.message).toContain('235 (S235)');
  });
});

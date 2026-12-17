import { expect, test } from 'vitest';
import {
  ArtifactCollectionSchema,
  ArtifactManifestSchema,
  ArtifactPlanSchema,
  type ArtifactFormula,
} from '../src/contracts/artifact.ts';
import { evaluateArtifactPlan } from '../src/verification/artifact.ts';

const calculation: ArtifactFormula = {
  kind: 'formula',
  name: 'share',
  description: 'Share',
  glyph: 's',
  unit: 'm',
  numericType: 'float',
  rootKey: 'ratio',
  nodes: [
    {
      key: 'ratio',
      mode: 'FUNCTION',
      functionId: 'fg.divide',
      args: ['a', 'b'],
    },
    { key: 'a', mode: 'SYMBOL', name: 'length' },
    { key: 'b', mode: 'SYMBOL', name: 'parts' },
  ],
};
const example = {
  version: 1,
  title: 'Share a length',
  sectionTitle: 'Equal parts',
  inputs: [
    {
      name: 'length',
      description: 'Length',
      glyph: 'L',
      unit: 'm',
      numericType: 'float',
      default: 6,
    },
    {
      name: 'parts',
      description: 'Number of parts',
      glyph: 'n',
      unit: '',
      numericType: 'int',
      default: 2,
    },
  ],
  items: [calculation],
  outputs: [{ name: 'per_piece', symbol: 'share' }],
};

test('rebinds inputs, evaluates dependencies and selects the declared output', () => {
  const plan = ArtifactPlanSchema.parse(example);
  for (const [value, expected] of [
    [2, 3],
    [3, 2],
    [2, 3],
  ]) {
    expect(evaluateArtifactPlan(plan, { parts: value })).toMatchObject({
      ok: true,
      outputs: { per_piece: expected },
    });
  }
  expect(evaluateArtifactPlan(plan, { parts: 0 })).toMatchObject({
    ok: false,
    message: expect.stringContaining('zero'),
  });
  expect(evaluateArtifactPlan(plan, { parts: 1.5 })).toMatchObject({
    ok: false,
  });
  expect(evaluateArtifactPlan(plan, { arbitrary: 2 })).toMatchObject({
    ok: false,
  });
  delete plan.inputs[0].default;
  expect(evaluateArtifactPlan(plan)).toEqual({
    ok: false,
    message: 'Enter a value for Length.',
  });
});

test('checks double precision values and exact Python integer arithmetic independently', () => {
  const plan = ArtifactPlanSchema.parse({
    ...example,
    inputs: [
      {
        ...example.inputs[0],
        default: Number.MAX_SAFE_INTEGER,
        defaultNumericKind: 'int',
      },
    ],
    items: [
      {
        ...calculation,
        nodes: [
          {
            key: 'ratio',
            mode: 'FUNCTION',
            functionId: 'fg.add',
            args: ['a', 'b'],
          },
          { key: 'a', mode: 'SYMBOL', name: 'length' },
          { key: 'b', mode: 'LITERAL', value: 1, numericKind: 'int' },
        ],
      },
    ],
  });
  expect(evaluateArtifactPlan(plan)).toMatchObject({
    ok: false,
    message: expect.stringContaining('range'),
  });
  expect(
    evaluateArtifactPlan(plan, { length: Number.MAX_SAFE_INTEGER }),
  ).toMatchObject({ ok: true, outputs: { per_piece: 2 ** 53 } });
  expect(
    evaluateArtifactPlan(plan, { length: String(Number.MAX_SAFE_INTEGER) }),
  ).toMatchObject({ ok: false, message: expect.stringContaining('range') });
  expect(
    evaluateArtifactPlan(plan, { length: Number.MAX_SAFE_INTEGER + '.0' }),
  ).toMatchObject({ ok: true, outputs: { per_piece: 2 ** 53 } });
  const integerResult = ArtifactPlanSchema.parse({
    ...example,
    items: [{ ...calculation, numericType: 'int' }],
  });
  expect(evaluateArtifactPlan(integerResult)).toMatchObject({
    ok: false,
    message: 'Share requires an integer result.',
  });
  expect(evaluateArtifactPlan(integerResult, { parts: '2.0' })).toMatchObject({
    ok: false,
    message: 'Number of parts requires an integer input.',
  });
  expect(evaluateArtifactPlan(integerResult, { length: '3a' })).toMatchObject({
    ok: false,
    message: 'Enter a number for Length.',
  });
});

test('validates the full program before arithmetic, including dormant and disconnected nodes', () => {
  const valid = calculation.nodes;
  const invalid = [
    [valid[0], valid[1]],
    [...valid, valid[1]],
    [...valid, { key: 'extra', mode: 'LITERAL', value: 9, numericKind: 'int' }],
    [{ ...valid[0], args: ['a', 'ratio'] }, ...valid.slice(1)],
    [{ ...valid[0], args: ['a'] }, ...valid.slice(1)],
    [{ ...valid[0], functionId: 'fg.log' }, ...valid.slice(1)],
    [valid[0], { ...valid[1], name: 'share' }, valid[2]],
  ];
  for (const nodes of invalid)
    expect(
      ArtifactPlanSchema.safeParse({
        ...example,
        items: [{ ...calculation, nodes }],
      }).success,
    ).toBe(false);
  for (const overrides of [
    { version: 2 },
    { unknown: true },
    { inputs: [...example.inputs, example.inputs[0]] },
    { outputs: [{ name: 'x', symbol: 'unknown' }] },
  ])
    expect(
      ArtifactPlanSchema.safeParse({ ...example, ...overrides }).success,
    ).toBe(false);
});

test('rejects shared-node diamond DAGs in formula graphs while keeping tree formulas valid', () => {
  const repeatedArg = [
    {
      key: 'ratio',
      mode: 'FUNCTION',
      functionId: 'fg.add',
      args: ['a', 'a'],
    },
    { key: 'a', mode: 'SYMBOL', name: 'length' },
  ];
  const indirectDiamond = [
    {
      key: 'ratio',
      mode: 'FUNCTION',
      functionId: 'fg.add',
      args: ['left', 'right'],
    },
    {
      key: 'left',
      mode: 'FUNCTION',
      functionId: 'fg.uminus',
      args: ['leaf'],
    },
    {
      key: 'right',
      mode: 'FUNCTION',
      functionId: 'fg.uminus',
      args: ['leaf'],
    },
    { key: 'leaf', mode: 'SYMBOL', name: 'length' },
  ];
  const deepDiamond = [
    ...Array.from({ length: 30 }, (_, index) => ({
      key: `n${index}`,
      mode: 'FUNCTION' as const,
      functionId: 'fg.add' as const,
      args: [`n${index + 1}`, `n${index + 1}`],
    })),
    { key: 'n30', mode: 'SYMBOL' as const, name: 'length' },
  ];
  for (const [rootKey, nodes] of [
    ['ratio', repeatedArg],
    ['ratio', indirectDiamond],
    ['n0', deepDiamond],
  ] as const) {
    const parsed = ArtifactPlanSchema.safeParse({
      ...example,
      items: [{ ...calculation, rootKey, nodes }],
    });
    expect(parsed.success).toBe(false);
    if (!parsed.success)
      expect(parsed.error.issues[0]?.message).toContain('must have one parent');
  }
  const distinctLeaves = ArtifactPlanSchema.safeParse({
    ...example,
    items: [
      {
        ...calculation,
        nodes: [
          {
            key: 'ratio',
            mode: 'FUNCTION',
            functionId: 'fg.add',
            args: ['a', 'b'],
          },
          { key: 'a', mode: 'SYMBOL', name: 'length' },
          { key: 'b', mode: 'SYMBOL', name: 'length' },
        ],
      },
    ],
  });
  expect(distinctLeaves.success).toBe(true);
});

test('manifest and embedded collection validate ordered reports with distinct IDs', () => {
  const first = {
    id: 'a',
    title: 'A',
    source: 'calculations/synthetic.cso.py',
    function: 'f',
  };
  const second = {
    ...first,
    id: 'b',
    function: 'g',
    reference: 'references/b.json',
  };
  expect(ArtifactManifestSchema.parse([first, second])).toEqual([
    first,
    second,
  ]);
  for (const entries of [
    [],
    [first, first],
    [{ ...first, source: '../other.cso.py' }],
    [{ ...first, source: 'C:/other.cso.py' }],
  ]) {
    expect(ArtifactManifestSchema.safeParse(entries).success).toBe(false);
  }
  const a = { id: first.id, title: first.title, plan: example };
  const b = { ...a, id: second.id };
  expect(
    ArtifactCollectionSchema.parse({ reports: [a, b] }).reports.map(
      (r) => r.id,
    ),
  ).toEqual(['a', 'b']);
  for (const reports of [
    [],
    [a, a],
    [a, { ...b, plan: { ...example, version: 2 } }],
  ]) {
    expect(ArtifactCollectionSchema.safeParse({ reports }).success).toBe(false);
  }
});

test('returns evaluated numericKinds for inputs and computed formulas', () => {
  const plan = ArtifactPlanSchema.parse({
    ...example,
    items: [
      calculation,
      {
        kind: 'formula',
        name: 'double_parts',
        description: 'Double parts',
        glyph: 'n_{2}',
        unit: '',
        numericType: 'int',
        rootKey: 'sum',
        nodes: [
          {
            key: 'sum',
            mode: 'FUNCTION',
            functionId: 'fg.add',
            args: ['p', 'one'],
          },
          { key: 'p', mode: 'SYMBOL', name: 'parts' },
          { key: 'one', mode: 'LITERAL', value: 1, numericKind: 'int' },
        ],
      },
    ],
  });
  const result = evaluateArtifactPlan(plan, { length: '4', parts: '2' });
  expect(result.ok).toBe(true);
  if (!result.ok) return;
  expect(Object.fromEntries(result.numericKinds)).toEqual({
    length: 'int',
    parts: 'int',
    share: 'float',
    double_parts: 'int',
  });
  const floatResult = evaluateArtifactPlan(plan, { length: '4.0', parts: '2' });
  expect(floatResult.ok).toBe(true);
  if (!floatResult.ok) return;
  expect(floatResult.numericKinds.get('length')).toBe('float');
});

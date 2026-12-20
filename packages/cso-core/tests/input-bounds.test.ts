import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import {
  ArtifactPlanSchema,
  AuthoringEvidenceSchema,
  CalculationDefinitionSchema,
  CalculationSourceSymbolSchema,
  ExecutionPayloadSchema,
  InputBoundsSchema,
  PreparedDocumentSectionSchema,
  PreparedInheritedBoundSchema,
  SheetSymbolSchema,
  addInputBoundsIssues,
  boundsEqual,
  boundsImplies,
  createSheetFromCalculationSourceObject,
  evaluateArtifactPlan,
  formatBoundValue,
  formatInputBounds,
  matchesInputBounds,
  namespacedId,
  sourceClosureHash,
  verifyExecution,
  type ArtifactPlan,
  type CalculationSourceSectionItem,
  type ExecutionPayload,
  type InputBounds,
  type NumericKind,
} from '../src/index.ts';

const customCodes = (result: z.ZodSafeParseResult<unknown>) =>
  result.success
    ? []
    : result.error.issues.flatMap((issue) =>
        issue.code === 'custom' && typeof issue.params?.diagnosticCode === 'string'
          ? [issue.params.diagnosticCode]
          : [],
      );

const validateBounds = (
  bounds: InputBounds,
  numericType: NumericKind | undefined,
  basePath?: readonly (string | number)[],
) => {
  const schema = z.any().superRefine((value: InputBounds, ctx) => {
    const ok = addInputBoundsIssues(value, numericType, ctx, basePath);
    if (ok !== (ctx.issues.length === 0)) {
      throw new Error('addInputBoundsIssues return value disagreed with issues');
    }
  });
  return schema.safeParse(bounds);
};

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
      numericType: 'float' as const,
      glyph: 'o_{x}',
      description: 'Output',
      unit: 'mm',
    },
  ],
};

const basePlan: ArtifactPlan = {
  version: 1,
  title: 'Bounds plan',
  sectionTitle: 'Bounds',
  inputs: [
    {
      name: 'thickness',
      numericType: 'float',
      glyph: 't_{el}',
      description: 'Plate thickness',
      unit: 'mm',
      default: 10,
      defaultNumericKind: 'float',
      bounds: { gt: 0, le: 150, reason: 'Standard plate range' },
    },
    {
      name: 'layers',
      numericType: 'int',
      glyph: 'n_{ly}',
      description: 'Layer count',
      unit: '',
      default: 2,
      defaultNumericKind: 'int',
      bounds: { ge: 1, lt: 5 },
    },
  ],
  items: [
    {
      kind: 'formula',
      name: 'total',
      numericType: 'float',
      glyph: 't_{tot}',
      description: 'Total thickness',
      unit: 'mm',
      rootKey: 'r',
      nodes: [
        { key: 'a', mode: 'SYMBOL', name: 'thickness' },
        { key: 'b', mode: 'SYMBOL', name: 'layers' },
        {
          key: 'r',
          mode: 'FUNCTION',
          functionId: 'fg.multiply',
          args: ['a', 'b'],
        },
      ],
    },
  ],
  outputs: [{ name: 'total', symbol: 'total' }],
};

const span = (moduleId: string, line: number) => ({
  moduleId,
  start: { line, column: 0 },
  end: { line, column: 10 },
});

const symId = (invocationId: string, localId: string) =>
  namespacedId('symbol', invocationId, localId);

const numNode = (
  key: string,
  value: number,
  numericKind: NumericKind = 'float',
) => ({
  key,
  mode: 'LITERAL' as const,
  literal: { kind: 'number' as const, value, numericKind },
});

function makeRootExecution({
  value = 5,
  paramBounds,
  symbolBounds,
}: {
  value?: number;
  paramBounds?: InputBounds;
  symbolBounds?: InputBounds;
}): ExecutionPayload {
  const mod = 'calc.cso.py';
  const hash = 'a'.repeat(64);
  const wId = symId('root', 'w');
  const rootSec = namespacedId('section', 'root', 's');
  return {
    cso: {
      schemaVersion: '1.0.0' as const,
      title: 'Root bounds',
      source: { id: 'root-bounds', metadata: {} },
      rootSectionIds: [rootSec],
      sections: [
        {
          id: rootSec,
          title: 'Root',
          items: [
            {
              kind: 'symbol' as const,
              symbol: {
                id: wId,
                glyph: 'w',
                unit: 'mm',
                ...(symbolBounds !== undefined ? { bounds: symbolBounds } : {}),
                valueTree: {
                  rootKey: 'n1',
                  result: {
                    kind: 'number' as const,
                    value,
                    numericKind: 'float' as const,
                  },
                  nodes: [numNode('n1', value, 'float')],
                },
              },
            },
          ],
        },
      ],
    },
    authoring: {
      version: '2' as const,
      parameters: [
        {
          invocationId: 'root',
          parameterName: 'w',
          symbolId: wId,
          numericType: 'float' as const,
          unit: 'mm',
          ...(paramBounds !== undefined ? { bounds: paramBounds } : {}),
          location: span(mod, 1),
          origin: { kind: 'local' as const },
        },
      ],
      uses: [],
      outputDeclarations: [
        {
          invocationId: 'root',
          name: 'out',
          symbolId: wId,
          source: { kind: 'symbol' as const, symbolId: wId },
          location: span(mod, 2),
        },
      ],
      outputs: [
        {
          invocationId: 'root',
          name: 'out',
          symbolId: wId,
          value,
          numericKind: 'float' as const,
          source: { kind: 'symbol' as const, symbolId: wId },
          location: span(mod, 2),
        },
      ],
    },
    entry: {
      moduleId: mod,
      function: 'main',
      sourceHash: hash,
      invocationId: 'root' as const,
      resolvedInputs: { w: value },
      resolvedInputKinds: { w: 'float' as const },
    },
    sourceManifest: [{ moduleId: mod, sha256: hash }],
    sourceClosureHash: sourceClosureHash([{ moduleId: mod, sha256: hash }]),
    invocations: [
      {
        id: 'root' as const,
        moduleId: mod,
        function: 'main',
        resolvedInputs: { w: value },
        resolvedInputKinds: { w: 'float' as const },
        inputBindings: [
          {
            kind: 'entrySupplied' as const,
            parameterName: 'w',
            parameterLocation: span(mod, 1),
            value,
            numericKind: 'float' as const,
          },
        ],
        symbols: [
          {
            kind: 'input' as const,
            symbolId: wId,
            localId: 'w',
            variableName: 'w',
            definitionLocation: span(mod, 1),
            givenSource: { kind: 'parameter' as const, parameterName: 'w' },
          },
        ],
      },
    ],
    observations: [
      {
        symbolId: wId,
        invocationId: 'root',
        kind: 'input' as const,
        definitionLocation: span(mod, 1),
        value,
        numericKind: 'float' as const,
      },
    ],
    assets: [],
    versions: {
      pythonPackage: '1.2.0',
      pythonInterpreter: 'python3',
      pythonVersion: '3.14.0',
    },
  };
}

function makeChildExecution({
  rootValue,
  childResolved = rootValue,
  rootBounds,
  childBounds,
  inherited = false,
  oneUlpFormula = false,
}: {
  rootValue: number;
  childResolved?: number;
  rootBounds?: InputBounds;
  childBounds?: InputBounds;
  inherited?: boolean;
  oneUlpFormula?: boolean;
}): ExecutionPayload {
  const mod = 'calc.cso.py';
  const hash = 'a'.repeat(64);
  const wId = symId('root', 'w');
  const fId = symId('root', 'f');
  const aId = symId('root/child', 'a');
  const cId = symId('root/child', 'c');
  const rootSec = namespacedId('section', 'root', 's');
  const childSec = namespacedId('section', 'root/child', 's');
  const callerSourceId = oneUlpFormula ? fId : wId;
  const callerSourceNodeKey = oneUlpFormula ? 'n0' : 'n1';
  const childSymbolId = inherited ? callerSourceId : aId;

  const rootItems: CalculationSourceSectionItem[] = [
    {
      kind: 'symbol' as const,
      symbol: {
        id: wId,
        glyph: 'w',
        unit: 'm',
        ...(rootBounds !== undefined ? { bounds: rootBounds } : {}),
        valueTree: {
          rootKey: 'n1',
          result: {
            kind: 'number' as const,
            value: rootValue,
            numericKind: 'float' as const,
          },
          nodes: [numNode('n1', rootValue, 'float')],
        },
      },
    },
  ];
  if (oneUlpFormula) {
    rootItems.push({
      kind: 'symbol' as const,
      symbol: {
        id: fId,
        glyph: 'f',
        unit: 'm',
        valueTree: {
          rootKey: 'n0',
          result: {
            kind: 'number' as const,
            value: childResolved,
            numericKind: 'float' as const,
          },
          nodes: [
            {
              key: 'n0',
              mode: 'FUNCTION' as const,
              funcSpec: { id: 'fg.add' },
              funcArgs: [{ key: 'n1' }, { key: 'n2' }],
              result: {
                kind: 'number' as const,
                value: childResolved,
                numericKind: 'float' as const,
              },
            },
            { key: 'n1', mode: 'SYMBOL' as const, symbol: { id: wId } },
            numNode('n2', Number.EPSILON, 'float'),
          ],
        },
      },
    });
  }
  rootItems.push({ kind: 'section' as const, id: childSec });

  const childItems: CalculationSourceSectionItem[] = inherited
    ? [
        {
          kind: 'symbol' as const,
          symbol: {
            id: cId,
            glyph: 'c_{child}',
            unit: 'm',
            valueTree: {
              rootKey: 'n1',
              result: {
                kind: 'number' as const,
                value: 2,
                numericKind: 'float' as const,
              },
              nodes: [numNode('n1', 2, 'float')],
            },
          },
        },
      ]
    : [
        {
          kind: 'symbol' as const,
          symbol: {
            id: aId,
            glyph: 'a_{child}',
            unit: 'm',
            ...(childBounds !== undefined ? { bounds: childBounds } : {}),
            valueTree: {
              rootKey: 'n1',
              result: {
                kind: 'number' as const,
                value: childResolved,
                numericKind: 'float' as const,
              },
              nodes: [
                {
                  key: 'n1',
                  mode: 'SYMBOL' as const,
                  symbol: { id: callerSourceId },
                },
              ],
            },
          },
        },
      ];
  const outId = inherited ? cId : aId;
  const outValue = inherited ? 2 : childResolved;

  return {
    cso: {
      schemaVersion: '1.0.0' as const,
      title: 'Child bounds',
      source: { id: 'child-bounds', metadata: {} },
      rootSectionIds: [rootSec],
      sections: [
        { id: rootSec, title: 'Root', items: rootItems },
        { id: childSec, title: 'Child', items: childItems },
      ],
    },
    authoring: {
      version: '2' as const,
      parameters: [
        {
          invocationId: 'root',
          parameterName: 'w',
          symbolId: wId,
          numericType: 'float' as const,
          unit: 'm',
          ...(rootBounds !== undefined ? { bounds: rootBounds } : {}),
          location: span(mod, 1),
          origin: { kind: 'local' as const },
        },
        {
          invocationId: 'root/child',
          parameterName: 'v',
          symbolId: childSymbolId,
          numericType: 'float' as const,
          unit: 'm',
          ...(childBounds !== undefined ? { bounds: childBounds } : {}),
          location: span(mod, 6),
          origin: inherited
            ? oneUlpFormula
              ? ({ kind: 'symbol' as const, symbolId: fId } as const)
              : ({
                  kind: 'parameter' as const,
                  invocationId: 'root',
                  parameterName: 'w',
                } as const)
            : ({ kind: 'local' as const } as const),
        },
      ],
      uses: [],
      outputDeclarations: [
        {
          invocationId: 'root',
          name: 'out',
          symbolId: outId,
          source: {
            kind: 'output' as const,
            invocationId: 'root/child',
            outputName: 'out',
          },
          location: span(mod, 4),
        },
        {
          invocationId: 'root/child',
          name: 'out',
          symbolId: outId,
          source: { kind: 'symbol' as const, symbolId: outId },
          location: span(mod, 8),
        },
      ],
      outputs: [
        {
          invocationId: 'root',
          name: 'out',
          symbolId: outId,
          value: outValue,
          numericKind: 'float' as const,
          source: {
            kind: 'output' as const,
            invocationId: 'root/child',
            outputName: 'out',
          },
          location: span(mod, 4),
        },
        {
          invocationId: 'root/child',
          name: 'out',
          symbolId: outId,
          value: outValue,
          numericKind: 'float' as const,
          source: { kind: 'symbol' as const, symbolId: outId },
          location: span(mod, 8),
        },
      ],
    },
    entry: {
      moduleId: mod,
      function: 'main',
      sourceHash: hash,
      invocationId: 'root' as const,
      resolvedInputs: { w: rootValue },
      resolvedInputKinds: { w: 'float' as const },
    },
    sourceManifest: [{ moduleId: mod, sha256: hash }],
    sourceClosureHash: sourceClosureHash([{ moduleId: mod, sha256: hash }]),
    invocations: [
      {
        id: 'root' as const,
        moduleId: mod,
        function: 'main',
        resolvedInputs: { w: rootValue },
        resolvedInputKinds: { w: 'float' as const },
        inputBindings: [
          {
            kind: 'entrySupplied' as const,
            parameterName: 'w',
            parameterLocation: span(mod, 1),
            value: rootValue,
            numericKind: 'float' as const,
          },
        ],
        symbols: [
          {
            kind: 'input' as const,
            symbolId: wId,
            localId: 'w',
            variableName: 'w',
            definitionLocation: span(mod, 1),
            givenSource: { kind: 'parameter' as const, parameterName: 'w' },
          },
          ...(oneUlpFormula
            ? [
                {
                  kind: 'formula' as const,
                  symbolId: fId,
                  localId: 'f',
                  variableName: 'f',
                  definitionLocation: span(mod, 2),
                  address: { symbolId: fId, nodeKey: 'n0' },
                },
              ]
            : []),
        ],
      },
      {
        id: 'root/child',
        parentInvocationId: 'root',
        callBindingName: 'child',
        callSite: span(mod, 3),
        moduleId: mod,
        function: 'inner',
        resolvedInputs: { v: childResolved },
        resolvedInputKinds: { v: 'float' as const },
        inputBindings: [
          {
            kind: 'callerSymbol' as const,
            parameterName: 'v',
            parameterLocation: span(mod, 6),
            callerLocation: span(mod, 3),
            source: { symbolId: callerSourceId, nodeKey: callerSourceNodeKey },
          },
        ],
        symbols: inherited
          ? [
              {
                kind: 'constant' as const,
                symbolId: cId,
                localId: 'c',
                variableName: 'c',
                definitionLocation: span(mod, 7),
                literal: {
                  value: 2,
                  numericKind: 'float' as const,
                  location: span(mod, 7),
                },
              },
            ]
          : [
              {
                kind: 'input' as const,
                symbolId: aId,
                localId: 'a',
                variableName: 'a',
                definitionLocation: span(mod, 7),
                givenSource: {
                  kind: 'parameter' as const,
                  parameterName: 'v',
                },
              },
            ],
      },
    ],
    observations: [
      {
        symbolId: wId,
        invocationId: 'root',
        kind: 'input' as const,
        definitionLocation: span(mod, 1),
        value: rootValue,
        numericKind: 'float' as const,
      },
      ...(oneUlpFormula
        ? [
            {
              symbolId: fId,
              invocationId: 'root',
              kind: 'formula' as const,
              definitionLocation: span(mod, 2),
              value: childResolved,
              numericKind: 'float' as const,
            },
          ]
        : []),
      {
        symbolId: outId,
        invocationId: 'root/child',
        kind: inherited ? ('constant' as const) : ('input' as const),
        definitionLocation: span(mod, 7),
        value: outValue,
        numericKind: 'float' as const,
      },
    ],
    assets: [],
    versions: {
      pythonPackage: '1.2.0',
      pythonInterpreter: 'python3',
      pythonVersion: '3.14.0',
    },
  };
}

describe('InputBoundsSchema and helpers', () => {
  it('validates structure, requires at least one bound, rejects blank reason and extra keys', () => {
    expect(InputBoundsSchema.safeParse({ gt: 0 }).success).toBe(true);
    expect(
      InputBoundsSchema.safeParse({ ge: 0, lt: 1, reason: 'unit interval' })
        .success,
    ).toBe(true);

    const empty = InputBoundsSchema.safeParse({});
    expect(empty.success).toBe(false);
    expect(customCodes(empty)).toContain('INVALID_BOUNDS');

    expect(InputBoundsSchema.safeParse({ reason: 'only reason' }).success).toBe(
      false,
    );
    expect(InputBoundsSchema.safeParse({ gt: 0, reason: '' }).success).toBe(
      false,
    );
    expect(InputBoundsSchema.safeParse({ gt: 0, reason: '   \t' }).success).toBe(
      false,
    );
    expect(InputBoundsSchema.safeParse({ gt: 0, extra: 1 }).success).toBe(
      false,
    );
  });

  it('validates numeric kinds, wide floats, signed zero, ordering, and empty int intervals', () => {
    expect(validateBounds({ gt: 1e20 }, 'float').success).toBe(true);
    expect(validateBounds({ gt: 1e20 }, undefined).success).toBe(true);
    expect(validateBounds({ ge: -0, lt: 1 }, 'float').success).toBe(true);
    expect(validateBounds({ gt: 1, lt: 3 }, 'int').success).toBe(true);
    expect(validateBounds({ ge: 1, le: 2 }, 'int').success).toBe(true);

    const intWide = validateBounds({ gt: 1e20 }, 'int');
    expect(intWide.success).toBe(false);
    expect(customCodes(intWide)).toContain('UNSUPPORTED_NUMERIC_RANGE');

    const intFloat = validateBounds({ ge: 1.5 }, 'int');
    expect(intFloat.success).toBe(false);
    expect(customCodes(intFloat)).toContain('NUMERIC_KIND_MISMATCH');

    const intNegZero = validateBounds({ ge: -0 }, 'int');
    expect(intNegZero.success).toBe(false);
    expect(customCodes(intNegZero)).toContain('NUMERIC_KIND_MISMATCH');

    const emptyInt = validateBounds({ gt: 1, lt: 2 }, 'int');
    expect(emptyInt.success).toBe(false);
    expect(customCodes(emptyInt)).toContain('INVALID_BOUNDS');
    expect(validateBounds({ gt: 1, lt: 2 }, 'float').success).toBe(true);

    for (const bad of [
      { gt: 0, ge: 0 },
      { lt: 5, le: 5 },
      { gt: 5, lt: 2 },
      { ge: 2, le: 2 },
      { gt: 2, lt: 2 },
      { ge: -0, le: 0 },
    ]) {
      const res = validateBounds(bad, 'float');
      expect(res.success).toBe(false);
      expect(customCodes(res)).toContain('INVALID_BOUNDS');
    }

    const withPath = validateBounds({ ge: 5, le: 1 }, 'float', ['custom', 0]);
    expect(withPath.success).toBe(false);
    if (!withPath.success) {
      expect(withPath.error.issues[0].path).toEqual(['custom', 0]);
    }
  });

  it('evaluates matchesInputBounds, boundsEqual, boundsImplies, and formatting', () => {
    expect(matchesInputBounds(-0, { ge: 0 })).toBe(true);
    expect(matchesInputBounds(-0, { gt: 0 })).toBe(false);
    expect(matchesInputBounds(1e-308, { gt: 0 })).toBe(true);
    expect(matchesInputBounds(0.5, { ge: 0, lt: 0.5 })).toBe(false);
    expect(matchesInputBounds(150, { gt: 0, le: 150 })).toBe(true);

    expect(boundsEqual(undefined, undefined)).toBe(true);
    expect(boundsEqual({ ge: -0 }, { ge: 0 })).toBe(true);
    expect(boundsEqual({ ge: 0 }, { gt: 0 })).toBe(false);
    expect(boundsEqual({ ge: 0, reason: 'a' }, { ge: 0, reason: 'b' })).toBe(
      false,
    );
    expect(boundsEqual({ ge: 0 }, undefined)).toBe(false);

    expect(boundsImplies(undefined, { gt: 0 })).toBe(false);
    expect(boundsImplies({ gt: 0 }, { ge: 0 })).toBe(true);
    expect(boundsImplies({ ge: 0 }, { gt: 0 })).toBe(false);
    expect(boundsImplies({ ge: 1 }, { gt: 0 })).toBe(true);
    expect(boundsImplies({ lt: 10 }, { le: 10 })).toBe(true);
    expect(boundsImplies({ le: 10 }, { lt: 10 })).toBe(false);
    expect(boundsImplies({ gt: 0, lt: 10 }, { ge: 0 })).toBe(true);
    expect(boundsImplies({ ge: 0 }, { ge: 0, lt: 10 })).toBe(false);

    expect(formatBoundValue(-0)).toBe('0');
    expect(formatBoundValue(1.5)).toBe('1.5');
    expect(formatInputBounds({ gt: 0 }, { unit: 'mm' })).toBe('> 0');
    expect(formatInputBounds({ ge: 5 }, { unit: 'mm' })).toBe('≥ 5 mm');
    expect(formatInputBounds({ lt: 0 }, { unit: 'mm' })).toBe('< 0');
    expect(formatInputBounds({ le: 10 }, { unit: 'mm' })).toBe('≤ 10 mm');
    expect(formatInputBounds({ ge: 0, lt: 0.5 })).toBe('[0, 0.5)');
    expect(formatInputBounds({ gt: 0, le: 150 }, { unit: 'mm' })).toBe(
      '(0, 150] mm',
    );
    expect(
      formatInputBounds({ gt: 0, le: 150 }, { unit: 'mm', symbol: 't' }),
    ).toBe('0 < t ≤ 150 mm');
    expect(formatInputBounds({ ge: -0, lt: 1 }, { symbol: 'x' })).toBe(
      '0 ≤ x < 1',
    );
  });
});

describe('input bounds across contracts and converters', () => {
  it('validates bounds on CalculationDefinitionSchema and ArtifactPlanSchema including missing defaults and conflicts', () => {
    expect(ArtifactPlanSchema.safeParse(basePlan).success).toBe(true);
    expect(
      CalculationDefinitionSchema.safeParse({
        ...baseDefinition,
        inputs: basePlan.inputs,
      }).success,
    ).toBe(true);

    const noDefaultInvalid = CalculationDefinitionSchema.safeParse({
      ...baseDefinition,
      inputs: [
        {
          name: 'x',
          numericType: 'int',
          glyph: 'x',
          description: 'X',
          unit: '',
          bounds: { gt: 1, lt: 2 },
        },
      ],
    });
    expect(noDefaultInvalid.success).toBe(false);
    expect(customCodes(noDefaultInvalid)).toContain('INVALID_BOUNDS');

    const bothChoicesAndBounds = CalculationDefinitionSchema.safeParse({
      ...baseDefinition,
      inputs: [
        {
          ...basePlan.inputs[1],
          choices: [{ value: 1 }, { value: 2 }],
        },
      ],
    });
    expect(bothChoicesAndBounds.success).toBe(false);
    expect(customCodes(bothChoicesAndBounds)).toContain('INVALID_BOUNDS');

    const badDefault = ArtifactPlanSchema.safeParse({
      ...basePlan,
      inputs: [{ ...basePlan.inputs[0], default: 0 }, basePlan.inputs[1]],
    });
    expect(badDefault.success).toBe(false);
    expect(customCodes(badDefault)).toContain('INVALID_DEFAULT_BOUNDS');
    if (!badDefault.success) {
      expect(badDefault.error.issues[0].message).toContain('(0, 150] mm');
    }
  });

  it('supports bounds on AuthoringEvidence, CSO symbol, Sheet symbol, PreparedDocumentSection, and forwards in to-sheet', () => {
    expect(
      AuthoringEvidenceSchema.safeParse({
        version: '2',
        parameters: [
          {
            invocationId: 'root',
            parameterName: 'w',
            symbolId: 's',
            numericType: 'float',
            unit: 'm',
            bounds: { gt: 0 },
            location: span('m.cso.py', 1),
            origin: { kind: 'local' },
          },
        ],
        uses: [],
        outputDeclarations: [],
        outputs: [],
      }).success,
    ).toBe(true);

    const baseSymbol = {
      id: 'w',
      glyph: 'w',
      description: 'Width',
      unit: 'm',
      valueTree: {
        rootKey: 'n1',
        result: { kind: 'number' as const, value: 2 },
        nodes: [numNode('n1', 2)],
      },
    };
    expect(
      CalculationSourceSymbolSchema.safeParse({
        ...baseSymbol,
        bounds: { gt: 0, lt: 1e20 },
      }).success,
    ).toBe(true);
    expect(
      CalculationSourceSymbolSchema.safeParse({
        ...baseSymbol,
        bounds: { gt: 5, lt: 1 },
      }).success,
    ).toBe(false);

    const sheetSymbol = {
      id: 'w',
      glyph: 'w',
      description: 'Width',
      unit: 'm',
      valueTree: {
        rootKey: 'n1',
        result: { kind: 'number' as const, value: 2 },
        nodes: [
          {
            kind: 'literal' as const,
            key: 'n1',
            value: { kind: 'number' as const, value: 2 },
          },
        ],
      },
    };
    expect(
      SheetSymbolSchema.safeParse({ ...sheetSymbol, bounds: { ge: 0 } })
        .success,
    ).toBe(true);
    expect(
      SheetSymbolSchema.safeParse({ ...sheetSymbol, bounds: { ge: 2, le: 2 } })
        .success,
    ).toBe(false);

    const converted = createSheetFromCalculationSourceObject(
      {
        schemaVersion: '1.0.0',
        title: 'Sheet',
        source: { id: 's', metadata: {} },
        rootSectionIds: ['sec'],
        sections: [
          {
            id: 'sec',
            title: 'Main',
            items: [
              {
                kind: 'symbol',
                symbol: { ...baseSymbol, bounds: { gt: 0 } },
              },
              {
                kind: 'symbol',
                symbol: { ...baseSymbol, id: 'u', glyph: 'u' },
              },
            ],
          },
        ],
      },
      { id: 'sheet', label: 'Sheet' },
    );
    expect(converted.sheet.symbols[0].bounds).toEqual({ gt: 0 });
    expect('bounds' in converted.sheet.symbols[1]).toBe(false);

    const inherited = {
      parameterName: 'v',
      symbolId: 's',
      glyph: 'v',
      unit: 'm',
      bounds: { gt: 10 },
      value: 12,
    };
    expect(PreparedInheritedBoundSchema.safeParse(inherited).success).toBe(
      true,
    );
    expect(
      PreparedDocumentSectionSchema.safeParse({
        id: 'sec',
        title: 'Child',
        sourcePlacementId: 'p',
        context: [],
        items: [],
        inheritedBounds: [inherited],
      }).success,
    ).toBe(true);
    expect(
      PreparedDocumentSectionSchema.safeParse({
        id: 'sec',
        title: 'Child',
        sourcePlacementId: 'p',
        context: [],
        items: [],
        inheritedBounds: [],
      }).success,
    ).toBe(false);
  });

  it('rejects mismatched local-origin bounds in ExecutionPayloadSchema', () => {
    const ok = ExecutionPayloadSchema.safeParse(
      makeRootExecution({
        value: 5,
        paramBounds: { ge: -0 },
        symbolBounds: { ge: 0 },
      }),
    );
    expect(ok.success).toBe(true);

    const mismatch = ExecutionPayloadSchema.safeParse(
      makeRootExecution({
        value: 5,
        paramBounds: { gt: 0 },
        symbolBounds: { ge: 0 },
      }),
    );
    expect(mismatch.success).toBe(false);
    expect(customCodes(mismatch)).toContain('INVALID_BOUNDS');
    if (!mismatch.success) {
      const issue = mismatch.error.issues.find(
        (item) =>
          item.code === 'custom' &&
          item.params?.diagnosticCode === 'INVALID_BOUNDS',
      );
      expect(issue?.code === 'custom' ? issue.params?.symbolId : undefined).toBe(
        symId('root', 'w'),
      );
    }
  });
});

describe('verification and evaluateArtifactPlan bounds enforcement', () => {
  it('enforces bounds in verifyExecution for root, stricter child, unused inherited binding, and 1-ULP expected crossing', () => {
    const rootOk = verifyExecution({
      execution: makeRootExecution({
        value: 5,
        paramBounds: { gt: 0 },
        symbolBounds: { gt: 0 },
      }),
    });
    expect(rootOk.ok).toBe(true);

    const rootBad = verifyExecution({
      execution: makeRootExecution({
        value: 0,
        paramBounds: { gt: 0, reason: 'positive width' },
        symbolBounds: { gt: 0, reason: 'positive width' },
      }),
    });
    expect(rootBad.ok).toBe(false);
    expect(rootBad.checks.inputConsistency.status).toBe('failed');
    const rootDiags = rootBad.diagnostics.filter(
      (d) => d.code === 'INPUT_OUT_OF_RANGE',
    );
    expect(rootDiags).toHaveLength(1);
    expect(rootDiags[0]).toMatchObject({
      stage: 'verification',
      check: 'inputConsistency',
      symbolId: symId('root', 'w'),
      invocationId: 'root',
    });
    expect(rootDiags[0].message).toContain('positive width');

    const childBad = verifyExecution({
      execution: makeChildExecution({
        rootValue: 5,
        rootBounds: { gt: 0 },
        childBounds: { gt: 10 },
      }),
    });
    expect(childBad.ok).toBe(false);
    expect(childBad.checks.inputConsistency.status).toBe('failed');
    expect(
      childBad.diagnostics.some(
        (d) =>
          d.code === 'INPUT_OUT_OF_RANGE' && d.invocationId === 'root/child',
      ),
    ).toBe(true);

    const unusedInherited = verifyExecution({
      execution: makeChildExecution({
        rootValue: 5,
        rootBounds: { gt: 0 },
        childBounds: { gt: 10 },
        inherited: true,
      }),
    });
    expect(unusedInherited.ok).toBe(false);
    expect(unusedInherited.checks.inputConsistency).toEqual({
      status: 'failed',
      counts: { checked: 2, passed: 1, failed: 1 },
      cacheCounts: { checked: 1, passed: 1, failed: 0 },
    });
    expect(
      unusedInherited.diagnostics.some(
        (d) =>
          d.code === 'INPUT_OUT_OF_RANGE' &&
          d.invocationId === 'root/child' &&
          d.symbolId === symId('root', 'w'),
      ),
    ).toBe(true);

    const ulpCrossing = verifyExecution({
      execution: makeChildExecution({
        rootValue: 1,
        childResolved: 1,
        childBounds: { le: 1 },
        inherited: true,
        oneUlpFormula: true,
      }),
    });
    expect(ulpCrossing.ok).toBe(false);
    const ulpDiags = ulpCrossing.diagnostics.filter(
      (d) => d.code === 'INPUT_OUT_OF_RANGE',
    );
    expect(ulpDiags).toHaveLength(1);
    expect(ulpDiags[0].message).toContain('Independently evaluated');
  });

  it('enforces bounds in evaluateArtifactPlan', () => {
    const ok = evaluateArtifactPlan(basePlan, { thickness: 150, layers: 4 });
    expect(ok.ok).toBe(true);
    if (ok.ok) expect(ok.outputs.total).toBe(600);

    const bad = evaluateArtifactPlan(basePlan, { thickness: 0 });
    expect(bad.ok).toBe(false);
    if (!bad.ok) {
      expect(bad.message).toBe(
        'Plate thickness must satisfy (0, 150] mm (Standard plate range).',
      );
    }

    const badInt = evaluateArtifactPlan(basePlan, { layers: '5' });
    expect(badInt.ok).toBe(false);
    if (!badInt.ok) {
      expect(badInt.message).toBe('Layer count must satisfy [1, 5).');
    }
  });
});

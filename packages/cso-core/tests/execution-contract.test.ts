import { describe, expect, test, vi } from 'vitest';
import { namespacedId, sourceClosureHash } from '../src/contracts/common.ts';
import {
  type ExecutionPayload,
  ExecutionPayloadSchema,
  ExecutionResponseSchema,
  InvocationSchema,
} from '../src/contracts/execution.ts';
import { scopedGlyph } from '../src/contracts/glyphs.ts';
import {
  parseExecutionResponse,
  verifyExecution,
} from '../src/verification/verify.ts';

const span = (moduleId: string, line: number) => ({
  moduleId,
  start: { line, column: 0 },
  end: { line, column: 10 },
});
const symbolId = (invocationId: string, localId: string) =>
  namespacedId('symbol', invocationId, localId);
const sectionId = (invocationId: string) =>
  namespacedId('section', invocationId, 'calculation');
const required = <T>(value: T | undefined): T => {
  if (value === undefined) {
    throw new Error('Fixture item is missing');
  }
  return value;
};
const symbolsFor = (invocationId: string, value = 2) => {
  const length = symbolId(invocationId, 'length');
  const scope = invocationId.split('/').slice(1).join(',');
  const glyph = (base: string) =>
    scope === '' ? base : scopedGlyph(base, scope);
  return [
    {
      id: length,
      glyph: glyph('x'),
      unit: 'm',
      valueTree: {
        rootKey: 'n1',
        result: { kind: 'number', value },
        nodes: [
          { key: 'n1', mode: 'LITERAL', literal: { kind: 'number', value } },
        ],
      },
    },
    {
      id: symbolId(invocationId, 'area'),
      glyph: glyph('A'),
      unit: 'm^2',
      valueTree: {
        rootKey: 'n2',
        result: { kind: 'number', value: value * value },
        nodes: [
          { key: 'n1', mode: 'SYMBOL', symbol: { id: length } },
          {
            key: 'n2',
            mode: 'FUNCTION',
            funcSpec: { id: 'fg.multiply' },
            funcArgs: [{ key: 'n1' }, { key: 'n1' }],
            result: { kind: 'number', value: value * value },
          },
        ],
      },
    },
  ];
};
const definitionsFor = (invocationId: string, moduleId: string) => [
  {
    symbolId: symbolId(invocationId, 'length'),
    localId: 'length',
    variableName: 'dimension',
    definitionLocation: span(moduleId, 10),
    kind: 'input',
    givenSource: { kind: 'parameter', parameterName: 'x' },
  },
  {
    symbolId: symbolId(invocationId, 'area'),
    localId: 'area',
    variableName: 'square_area',
    definitionLocation: span(moduleId, 20),
    kind: 'formula',
    address: { symbolId: symbolId(invocationId, 'area'), nodeKey: 'n2' },
  },
];
const makeExecution = (value = 2): ExecutionPayload => {
  const moduleId = 'estimate.cso.py';
  const sourceManifest = [{ moduleId, sha256: 'a'.repeat(64) }];
  const symbols = definitionsFor('root', moduleId);
  return ExecutionPayloadSchema.parse({
    cso: {
      schemaVersion: '1.0.0',
      title: 'Square',
      source: { id: 'square', metadata: {} },
      rootSectionIds: [sectionId('root')],
      sections: [
        {
          id: sectionId('root'),
          title: 'Square',
          items: symbolsFor('root', value).map((symbol) => ({
            kind: 'symbol',
            symbol,
          })),
        },
      ],
    },
    entry: {
      moduleId,
      function: 'estimate',
      sourceHash: 'a'.repeat(64),
      invocationId: 'root',
      resolvedInputs: { x: value },
    },
    sourceManifest,
    sourceClosureHash: sourceClosureHash(sourceManifest),
    invocations: [
      {
        id: 'root',
        moduleId,
        function: 'estimate',
        resolvedInputs: { x: value },
        inputBindings: [
          {
            kind: 'entrySupplied',
            parameterName: 'x',
            parameterLocation: span(moduleId, 2),
            value,
          },
        ],
        symbols,
      },
    ],
    observations: symbols.map((symbol, index) => ({
      symbolId: symbol.symbolId,
      invocationId: 'root',
      kind: symbol.kind,
      value: index === 0 ? value : value * value,
      definitionLocation: symbol.definitionLocation,
    })),
    assets: [],
    versions: {
      pythonPackage: '0.1.0',
      pythonInterpreter: 'python3',
      pythonVersion: '3.12.0',
    },
  });
};
const addChild = (
  execution: ExecutionPayload,
  name: string,
  parentId: string,
  callLine: number,
  sourceId: string,
): ExecutionPayload => {
  const parent = required(
    execution.invocations.find((invocation) => invocation.id === parentId),
  );
  const id = `${parentId}/${name}`;
  const moduleId = 'geometry.cso.py';
  const sourceManifest = execution.sourceManifest.some(
    (item) => item.moduleId === moduleId,
  )
    ? execution.sourceManifest
    : [...execution.sourceManifest, { moduleId, sha256: 'b'.repeat(64) }];
  const symbols = definitionsFor(id, moduleId);
  return ExecutionPayloadSchema.parse({
    ...execution,
    sourceManifest,
    sourceClosureHash: sourceClosureHash(sourceManifest),
    cso: {
      ...execution.cso,
      sections: [
        ...execution.cso.sections,
        {
          id: sectionId(id),
          title: name,
          items: symbolsFor(id).map((symbol) => ({ kind: 'symbol', symbol })),
        },
      ],
    },
    invocations: [
      ...execution.invocations,
      {
        id,
        parentInvocationId: parentId,
        callBindingName: name,
        callSite: span(parent.moduleId, callLine),
        moduleId,
        function: 'geometry',
        resolvedInputs: { x: 2 },
        inputBindings: [
          {
            kind: 'callerSymbol',
            parameterName: 'x',
            parameterLocation: span(moduleId, 2),
            callerLocation: span(parent.moduleId, callLine),
            source: {
              symbolId: sourceId,
              nodeKey: sourceId.endsWith(',"area"]') ? 'n2' : 'n1',
            },
          },
        ],
        symbols,
      },
    ],
    observations: [
      ...execution.observations,
      ...symbols.map((symbol, index) => ({
        symbolId: symbol.symbolId,
        invocationId: id,
        kind: symbol.kind,
        value: index === 0 ? 2 : 4,
        definitionLocation: symbol.definitionLocation,
      })),
    ],
  });
};
const makeNested = (): ExecutionPayload => {
  let execution = addChild(
    makeExecution(),
    'panel_a',
    'root',
    15,
    symbolId('root', 'length'),
  );
  execution = addChild(
    execution,
    'nested',
    'root/panel_a',
    15,
    symbolId('root/panel_a', 'length'),
  );
  return addChild(
    execution,
    'panel_b',
    'root',
    18,
    symbolId('root/panel_a', 'area'),
  );
};
const codes = (value: unknown): unknown[] => {
  const result = ExecutionPayloadSchema.safeParse(value);
  return result.success
    ? []
    : result.error.issues.flatMap((issue) =>
        issue.code === 'custom' ? [issue.params?.diagnosticCode] : [],
      );
};

describe('execution evidence contract', () => {
  test.each([0, -0])(
    'rejects opposite signed-zero entry and invocation identities (%s)',
    (value) => {
      const execution = makeExecution(value);
      execution.entry.resolvedInputs.x = -value;
      expect(codes(execution)).toContain('ENTRY_INVOCATION_MISMATCH');
      const report = verifyExecution({
        execution,
        referenceCases: [
          {
            id: 'zero',
            revision: '1',
            basis: {
              method: 'Arithmetic',
              derivation: 'Zero squared is zero',
              sourceDescription: 'Synthetic contract case',
            },
            binding: {
              entryModuleId: execution.entry.moduleId,
              entrySourceHash: execution.entry.sourceHash,
              sourceClosureHash: execution.sourceClosureHash,
              function: execution.entry.function,
              resolvedInputs: execution.entry.resolvedInputs,
            },
            expected: [
              { symbolId: symbolId('root', 'area'), value: 0, unit: 'm^2' },
            ],
          },
        ],
      });
      expect(report.ok).toBe(false);
      expect(report.checks.executionValidity.status).toBe('failed');
      expect(report.checks.independentReferenceAgreement.status).not.toBe(
        'passed',
      );
      expect(
        report.diagnostics.some(
          (diagnostic) => diagnostic.code === 'ENTRY_INVOCATION_MISMATCH',
        ),
      ).toBe(true);
    },
  );

  test('accepts qualified repeated local node keys and nested/repeated invocations', () => {
    const execution = makeNested();
    execution.invocations.reverse();
    execution.cso.sections[0]?.items.push({
      kind: 'symbolRef',
      id: symbolId('root', 'area'),
    });
    execution.operationObservations = [
      {
        address: { symbolId: symbolId('root', 'length'), nodeKey: 'n1' },
        invocationId: 'root',
        value: 2,
        location: span('estimate.cso.py', 10),
      },
      {
        address: { symbolId: symbolId('root', 'area'), nodeKey: 'n1' },
        invocationId: 'root',
        value: 2,
        location: span('estimate.cso.py', 20),
      },
    ];
    expect(
      ExecutionResponseSchema.parse({
        protocolVersion: '1',
        ok: true,
        diagnostics: [],
        execution,
      }).ok,
    ).toBe(true);
  });

  test('keeps wrong runtime, cache and binding values for numerical verification', () => {
    const execution = makeNested();
    required(execution.observations[0]).value = 999;
    const firstItem = required(required(execution.cso.sections[0]).items[0]);
    if (firstItem.kind !== 'symbol') {
      throw new Error('Expected fixture symbol');
    }
    firstItem.symbol.valueTree.result = { kind: 'number', value: 777 };
    const root = required(
      execution.invocations.find((invocation) => invocation.id === 'root'),
    );
    const firstBinding = required(root.inputBindings[0]);
    if (firstBinding.kind !== 'entrySupplied') {
      throw new Error('Expected supplied root binding');
    }
    firstBinding.value = 888;
    expect(ExecutionPayloadSchema.safeParse(execution).success).toBe(true);
  });

  test('requires strict root/child shapes and permits all accepted binding variants', () => {
    const root = required(makeExecution().invocations[0]);
    expect(
      InvocationSchema.safeParse({ ...root, parentInvocationId: 'other' })
        .success,
    ).toBe(false);
    expect(InvocationSchema.safeParse({ ...root, outputs: {} }).success).toBe(
      false,
    );
    expect(
      InvocationSchema.parse({
        ...root,
        inputBindings: [
          {
            kind: 'parsedDefault',
            parameterName: 'x',
            parameterLocation: span(root.moduleId, 2),
            value: 2,
            defaultLocation: span(root.moduleId, 2),
          },
        ],
      }).id,
    ).toBe('root');
    const child = required(
      makeNested().invocations.find(
        (invocation) => invocation.id === 'root/panel_a',
      ),
    );
    expect(
      InvocationSchema.parse({
        ...child,
        inputBindings: [
          {
            kind: 'callerLiteral',
            parameterName: 'x',
            parameterLocation: span(child.moduleId, 2),
            value: 2,
            callerLocation: span(root.moduleId, 15),
          },
        ],
      }).id,
    ).toBe(child.id);
    expect(
      InvocationSchema.safeParse({
        ...child,
        inputBindings: root.inputBindings,
      }).success,
    ).toBe(false);
  });

  test('structured failure has diagnostics and cannot carry successful execution', () => {
    const failure = {
      protocolVersion: '1',
      ok: false,
      diagnostics: [
        {
          code: 'UNSUPPORTED_SYNTAX',
          stage: 'source',
          message: 'Unsupported source statement',
        },
      ],
    };
    expect(ExecutionResponseSchema.parse(failure).ok).toBe(false);
    expect(
      ExecutionResponseSchema.safeParse({
        ...failure,
        execution: makeExecution(),
      }).success,
    ).toBe(false);
    expect(
      ExecutionResponseSchema.safeParse({ ...failure, diagnostics: [] })
        .success,
    ).toBe(false);
  });

  test('rejects missing, duplicate and orphan observations with stable codes', () => {
    const execution = makeExecution();
    expect(codes({ ...execution, observations: [] })).toContain(
      'MISSING_OBSERVATION',
    );
    expect(
      codes({
        ...execution,
        observations: [
          ...execution.observations,
          required(execution.observations[0]),
        ],
      }),
    ).toContain('DUPLICATE_OBSERVATION');
    expect(
      codes({
        ...execution,
        observations: [
          ...execution.observations,
          {
            ...required(execution.observations[0]),
            symbolId: symbolId('root', 'orphan'),
          },
        ],
      }),
    ).toContain('ORPHAN_OBSERVATION');
  });

  test('rejects observation identity, kind and source-location disagreement', () => {
    const execution = makeExecution();
    const first = required(execution.observations[0]);
    for (const [patch, code] of [
      [{ invocationId: 'root/unknown' }, 'OBSERVATION_INVOCATION_MISMATCH'],
      [{ kind: 'formula' }, 'OBSERVATION_KIND_MISMATCH'],
      [
        { definitionLocation: span('estimate.cso.py', 100) },
        'OBSERVATION_LOCATION_MISMATCH',
      ],
    ] as const) {
      expect(
        codes({
          ...execution,
          observations: [
            { ...first, ...patch },
            ...execution.observations.slice(1),
          ],
        }),
      ).toContain(code);
    }
  });

  test('rejects closure and entry disagreement without throwing from safeParse', () => {
    const execution = makeExecution();
    expect(
      codes({ ...execution, sourceClosureHash: 'c'.repeat(64) }),
    ).toContain('SOURCE_CLOSURE_HASH_MISMATCH');
    expect(
      codes({
        ...execution,
        entry: { ...execution.entry, sourceHash: 'c'.repeat(64) },
      }),
    ).toContain('ENTRY_SOURCE_HASH_MISMATCH');
    expect(
      codes({
        ...execution,
        sourceManifest: [
          ...execution.sourceManifest,
          required(execution.sourceManifest[0]),
        ],
      }),
    ).toContain('DUPLICATE_MODULE_ID');
    expect(
      codes({ ...execution, entry: { ...execution.entry, function: 'other' } }),
    ).toContain('ENTRY_INVOCATION_MISMATCH');
  });

  test('rejects missing, duplicate and foreign parameter bindings', () => {
    const execution = makeExecution();
    const root = required(execution.invocations[0]);
    const binding = required(root.inputBindings[0]);
    expect(
      codes({ ...execution, invocations: [{ ...root, inputBindings: [] }] }),
    ).toContain('MISSING_INPUT_BINDING');
    expect(
      codes({
        ...execution,
        invocations: [{ ...root, inputBindings: [binding, binding] }],
      }),
    ).toContain('DUPLICATE_INPUT_BINDING');
    expect(
      codes({
        ...execution,
        invocations: [
          { ...root, inputBindings: [{ ...binding, parameterName: 'other' }] },
        ],
      }),
    ).toContain('UNKNOWN_INPUT_BINDING');
    expect(
      codes({
        ...execution,
        invocations: [
          {
            ...root,
            inputBindings: [
              { ...binding, parameterLocation: span('missing.cso.py', 2) },
            ],
          },
        ],
      }),
    ).toContain('LOCATION_MODULE_MISMATCH');
  });

  test('rejects declaration gaps, namespaces, duplicate return keys and order changes', () => {
    const execution = makeExecution();
    const root = required(execution.invocations[0]);
    const first = required(root.symbols[0]);
    const second = required(root.symbols[1]);
    expect(
      codes({ ...execution, invocations: [{ ...root, symbols: [first] }] }),
    ).toContain('MISSING_SYMBOL_DEFINITION');
    expect(
      codes({
        ...execution,
        invocations: [
          { ...root, symbols: [{ ...first, localId: 'wrong' }, second] },
        ],
      }),
    ).toContain('SYMBOL_NAMESPACE_MISMATCH');
    expect(
      codes({
        ...execution,
        invocations: [
          {
            ...root,
            symbols: [first, { ...second, variableName: first.variableName }],
          },
        ],
      }),
    ).toContain('DUPLICATE_VARIABLE_NAME');
    expect(
      codes({
        ...execution,
        invocations: [{ ...root, symbols: [second, first] }],
      }),
    ).toContain('SYMBOL_DEFINITION_ORDER');
  });

  test('rejects disconnected invocation trees and wrong call-site modules', () => {
    const execution = makeNested();
    const child = required(
      execution.invocations.find(
        (invocation) => invocation.id === 'root/panel_a',
      ),
    );
    expect(
      codes({
        ...execution,
        invocations: execution.invocations.filter(
          (invocation) => invocation.id !== 'root',
        ),
      }),
    ).toContain('MISSING_ROOT_INVOCATION');
    expect(
      codes({
        ...execution,
        invocations: execution.invocations.map((invocation) =>
          invocation.id === child.id
            ? { ...child, parentInvocationId: 'unknown' }
            : invocation,
        ),
      }),
    ).toContain('DISCONNECTED_INVOCATION');
    expect(
      codes({
        ...execution,
        invocations: execution.invocations.map((invocation) =>
          invocation.id === child.id
            ? { ...child, callSite: span('geometry.cso.py', 15) }
            : invocation,
        ),
      }),
    ).toContain('LOCATION_MODULE_MISMATCH');
  });

  test('safeParse rejects malformed refined identity data without throwing', () => {
    const execution = makeExecution();
    const root = required(execution.invocations[0]);
    const first = required(root.symbols[0]);
    expect(
      ExecutionPayloadSchema.safeParse({
        ...execution,
        sourceManifest: [
          { moduleId: '../outside.cso.py', sha256: 'a'.repeat(64) },
        ],
      }).success,
    ).toBe(false);
    expect(
      ExecutionPayloadSchema.safeParse({
        ...execution,
        invocations: [
          {
            ...root,
            symbols: [
              { ...first, localId: '\uD800' },
              ...root.symbols.slice(1),
            ],
          },
        ],
      }).success,
    ).toBe(false);
    expect(
      ExecutionPayloadSchema.safeParse({
        ...execution,
        sourceManifest: [{ moduleId: '\uD800.cso.py', sha256: 'a'.repeat(64) }],
      }).success,
    ).toBe(false);
  });

  test('rejects unsafe observations, unknown assets and unnamespaced content', () => {
    const execution = makeExecution();
    for (const value of [Number.POSITIVE_INFINITY, Number.NaN, 2 ** 53]) {
      expect(
        ExecutionPayloadSchema.safeParse({
          ...execution,
          observations: [
            { ...required(execution.observations[0]), value },
            ...execution.observations.slice(1),
          ],
        }).success,
      ).toBe(false);
    }
    expect(
      codes({
        ...execution,
        assets: [
          {
            id: 'figure-bytes',
            moduleId: 'missing.cso.py',
            path: 'figure.png',
            mediaType: 'image/png',
            sha256: 'a'.repeat(64),
          },
        ],
      }),
    ).toContain('UNKNOWN_MODULE');
    const section = required(execution.cso.sections[0]);
    expect(
      codes({
        ...execution,
        cso: {
          ...execution.cso,
          sections: [
            {
              ...section,
              items: [
                ...section.items,
                {
                  kind: 'text',
                  id: 'unqualified',
                  text: { content: 'Explanation' },
                },
              ],
            },
          ],
        },
      }),
    ).toContain('ITEM_NAMESPACE_MISMATCH');
  });

  test('validates symbolic formula node literals through NumericValueSchema', () => {
    const execution = makeExecution();
    const literalIssues = (literal: Record<string, unknown>) => {
      const parsed = ExecutionPayloadSchema.safeParse({
        ...execution,
        methods: [
          {
            id: namespacedId('method', 'root', 'm'),
            localId: 'm',
            invocationId: 'root',
            title: 'M',
            moduleId: 'estimate.cso.py',
            function: 'calculate',
            sourceHash: 'a'.repeat(64),
            interfaceFingerprint: 'a'.repeat(64),
            revision: 'a'.repeat(64),
            parameterNames: [],
            outputNames: [],
            quantities: [
              {
                variableName: 'y',
                localId: 'y',
                kind: 'formula',
                role: 'output',
                selectionName: 'y',
                glyph: 'y',
                description: 'Y',
                unit: '',
                formulaText: '2',
                nodes: [
                  {
                    key: 'n1',
                    location: span('estimate.cso.py', 1),
                    mode: 'LITERAL',
                    literal,
                  },
                ],
              },
            ],
            content: [{ kind: 'quantity', variableName: 'y' }],
            helpers: [],
            location: span('estimate.cso.py', 1),
          },
        ],
      });
      return parsed.success
        ? []
        : parsed.error.issues.filter((issue) =>
            issue.path
              .join('.')
              .startsWith('methods.0.quantities.0.nodes.0.literal'),
          );
    };

    for (const [literal, expectedCode] of [
      [
        { kind: 'number', numericKind: 'int', value: 1.5 },
        'NUMERIC_KIND_MISMATCH',
      ],
      [
        { kind: 'number', numericKind: 'int', value: 1e20 },
        'UNSUPPORTED_NUMERIC_RANGE',
      ],
      [
        { kind: 'number', numericKind: 'int', value: -0 },
        'NUMERIC_KIND_MISMATCH',
      ],
    ] as const) {
      expect(literalIssues(literal)).toEqual([
        expect.objectContaining({
          code: 'custom',
          path: ['methods', 0, 'quantities', 0, 'nodes', 0, 'literal', 'value'],
          params: { diagnosticCode: expectedCode },
        }),
      ]);
    }
    expect(literalIssues({ kind: 'number', value: 2 })).not.toEqual([]);
    expect(
      literalIssues({ kind: 'number', numericKind: 'int', value: 2, extra: 1 }),
    ).not.toEqual([]);
    for (const valid of [
      { kind: 'number', numericKind: 'int', value: 2 },
      { kind: 'number', numericKind: 'float', value: 1e20 },
      { kind: 'number', numericKind: 'float', value: -0 },
    ]) {
      expect(literalIssues(valid)).toEqual([]);
    }
  });

  test('formats unstringifiable boundary values without throwing during verifyExecution', () => {
    const throwingTag = {
      toString: null,
      valueOf: null,
      get [Symbol.toStringTag]() {
        throw new Error('tag');
      },
    };
    const cases: unknown[] = [
      JSON.parse('{"toString":null,"valueOf":null}'),
      Object.create(null),
      {
        toString() {
          throw new Error('boom');
        },
      },
      [],
      throwingTag,
    ];
    for (const value of cases) {
      const report = verifyExecution({
        execution: { observations: [{ value }] },
      } as unknown as Parameters<typeof verifyExecution>[0]);
      expect(report.ok).toBe(false);
      expect(report.checks.executionValidity.status).toBe('failed');
      const diagnostic = report.diagnostics.find(
        (item) => item.code === 'NONNUMERIC_RESULT',
      );
      expect(diagnostic?.valueDisplay?.kind).toBe('unsupported');
      expect(diagnostic?.valueDisplay?.text.length).toBeGreaterThan(0);
    }
  });

  test('rejects duplicate method/table IDs, placements, colliding helper IDs, and invalid table bindings', () => {
    const mod = 'compare.cso.py';
    const hash = 'a'.repeat(64);
    const loc = (line: number) => span(mod, line);
    const xId = symbolId('root/a', 'x');
    const yId = symbolId('root/a', 'y');
    const kId = symbolId('root', 'k');
    const methodId = namespacedId('method', 'root', 'm');
    const tableId = namespacedId('table', 'root', 't');
    const rootSec = sectionId('root');
    const caseSec = sectionId('root/a');
    const sourceManifest = [{ moduleId: mod, sha256: hash }];
    const base = ExecutionPayloadSchema.parse({
      cso: {
        schemaVersion: '1.1.0',
        title: 'Compare',
        source: { id: 'compare', metadata: {} },
        rootSectionIds: [rootSec],
        sections: [
          {
            id: rootSec,
            title: 'Root',
            metadata: { invocationId: 'root' },
            items: [
              { kind: 'method', id: methodId },
              { kind: 'section', id: caseSec },
              { kind: 'table', id: tableId },
              {
                kind: 'symbol',
                symbol: {
                  id: kId,
                  glyph: 'k',
                  unit: '',
                  valueTree: {
                    rootKey: 'k0',
                    result: { kind: 'number', numericKind: 'int', value: 1 },
                    nodes: [
                      {
                        key: 'k0',
                        mode: 'LITERAL',
                        draft: '1',
                        literal: {
                          kind: 'number',
                          numericKind: 'int',
                          value: 1,
                        },
                      },
                    ],
                  },
                },
              },
            ],
          },
          {
            id: caseSec,
            title: 'Case A',
            metadata: { invocationId: 'root/a' },
            items: [
              {
                kind: 'symbol',
                symbol: {
                  id: xId,
                  glyph: scopedGlyph('x', 'a'),
                  unit: '',
                  valueTree: {
                    rootKey: 'x0',
                    result: { kind: 'number', numericKind: 'int', value: 3 },
                    nodes: [
                      {
                        key: 'x0',
                        mode: 'LITERAL',
                        literal: {
                          kind: 'number',
                          numericKind: 'int',
                          value: 3,
                        },
                      },
                    ],
                  },
                },
              },
              {
                kind: 'symbol',
                symbol: {
                  id: yId,
                  glyph: scopedGlyph('y', 'a'),
                  unit: '',
                  valueTree: {
                    rootKey: 'y0',
                    result: { kind: 'number', numericKind: 'int', value: 5 },
                    nodes: [
                      {
                        key: 'y0',
                        mode: 'FUNCTION',
                        funcSpec: { id: 'fg.add' },
                        funcArgs: [{ key: 'y1' }, { key: 'y2' }],
                        result: {
                          kind: 'number',
                          numericKind: 'int',
                          value: 5,
                        },
                      },
                      {
                        key: 'y1',
                        mode: 'SYMBOL',
                        symbol: { id: xId },
                        metadata: { parameterName: 'x', location: loc(3) },
                      },
                      {
                        key: 'y2',
                        mode: 'LITERAL',
                        draft: '2',
                        literal: {
                          kind: 'number',
                          numericKind: 'int',
                          value: 2,
                        },
                      },
                    ],
                  },
                },
              },
            ],
          },
        ],
      },
      authoring: {
        version: '2',
        parameters: [
          {
            invocationId: 'root/a',
            parameterName: 'x',
            symbolId: xId,
            numericType: 'int',
            unit: '',
            location: loc(2),
            origin: { kind: 'local' },
          },
        ],
        uses: [
          {
            invocationId: 'root/a',
            parameterName: 'x',
            address: { symbolId: yId, nodeKey: 'y1' },
            location: loc(3),
          },
        ],
        outputDeclarations: [
          {
            invocationId: 'root',
            name: 'k',
            symbolId: kId,
            source: { kind: 'symbol', symbolId: kId },
            location: loc(10),
          },
          {
            invocationId: 'root/a',
            name: 'y',
            symbolId: yId,
            source: { kind: 'symbol', symbolId: yId },
            location: loc(4),
          },
        ],
        outputs: [
          {
            invocationId: 'root',
            name: 'k',
            symbolId: kId,
            value: 1,
            numericKind: 'int',
            source: { kind: 'symbol', symbolId: kId },
            location: loc(10),
          },
          {
            invocationId: 'root/a',
            name: 'y',
            symbolId: yId,
            value: 5,
            numericKind: 'int',
            source: { kind: 'symbol', symbolId: yId },
            location: loc(4),
          },
        ],
      },
      entry: {
        moduleId: mod,
        function: 'compare',
        sourceHash: hash,
        invocationId: 'root',
        resolvedInputs: {},
        resolvedInputKinds: {},
      },
      sourceManifest,
      sourceClosureHash: sourceClosureHash(sourceManifest),
      invocations: [
        {
          id: 'root',
          moduleId: mod,
          function: 'compare',
          resolvedInputs: {},
          resolvedInputKinds: {},
          inputBindings: [],
          symbols: [
            {
              symbolId: kId,
              localId: 'k',
              variableName: 'k',
              definitionLocation: loc(9),
              kind: 'constant',
              literal: { value: 1, numericKind: 'int', location: loc(9) },
            },
          ],
        },
        {
          id: 'root/a',
          parentInvocationId: 'root',
          callBindingName: 'a',
          callSite: loc(7),
          moduleId: mod,
          function: 'step',
          resolvedInputs: { x: 3 },
          resolvedInputKinds: { x: 'int' },
          inputBindings: [
            {
              kind: 'callerLiteral',
              parameterName: 'x',
              parameterLocation: loc(2),
              callerLocation: loc(7),
              value: 3,
              numericKind: 'int',
            },
          ],
          symbols: [
            {
              symbolId: xId,
              localId: 'x',
              variableName: 'x',
              definitionLocation: loc(2),
              kind: 'input',
              givenSource: { kind: 'parameter', parameterName: 'x' },
            },
            {
              symbolId: yId,
              localId: 'y',
              variableName: 'y',
              definitionLocation: loc(3),
              kind: 'formula',
              address: { symbolId: yId, nodeKey: 'y0' },
            },
          ],
        },
      ],
      observations: [
        {
          symbolId: kId,
          invocationId: 'root',
          kind: 'constant',
          value: 1,
          numericKind: 'int',
          definitionLocation: loc(9),
        },
        {
          symbolId: xId,
          invocationId: 'root/a',
          kind: 'input',
          value: 3,
          numericKind: 'int',
          definitionLocation: loc(2),
        },
        {
          symbolId: yId,
          invocationId: 'root/a',
          kind: 'formula',
          value: 5,
          numericKind: 'int',
          definitionLocation: loc(3),
        },
      ],
      operationObservations: [
        {
          address: { symbolId: yId, nodeKey: 'y0' },
          invocationId: 'root/a',
          value: 5,
          numericKind: 'int',
          location: loc(3),
        },
      ],
      methods: [
        {
          id: methodId,
          localId: 'm',
          invocationId: 'root',
          title: 'Step',
          moduleId: mod,
          function: 'step',
          sourceHash: hash,
          interfaceFingerprint: hash,
          revision: hash,
          parameterNames: ['x'],
          outputNames: ['y'],
          quantities: [
            {
              variableName: 'x',
              localId: 'x',
              kind: 'input',
              role: 'input',
              selectionName: 'x',
              glyph: 'x',
              description: 'X',
              unit: '',
              formulaText: 'x',
              nodes: [
                {
                  key: 'x0',
                  location: loc(2),
                  mode: 'GIVEN_PARAMETER',
                  parameter: 'x',
                },
              ],
            },
            {
              variableName: 'y',
              localId: 'y',
              kind: 'formula',
              role: 'output',
              selectionName: 'y',
              glyph: 'y',
              description: 'Y',
              unit: '',
              formulaText: 'x + 2',
              nodes: [
                {
                  key: 'y0',
                  location: loc(3),
                  mode: 'FUNCTION',
                  funcSpec: { id: 'fg.add' },
                  funcArgs: [{ key: 'y1' }, { key: 'y2' }],
                },
                {
                  key: 'y1',
                  location: loc(3),
                  mode: 'SYMBOL',
                  ref: { kind: 'name', name: 'x' },
                },
                {
                  key: 'y2',
                  location: loc(3),
                  mode: 'LITERAL',
                  draft: '2',
                  literal: { kind: 'number', numericKind: 'int', value: 2 },
                },
              ],
            },
          ],
          content: [
            { kind: 'quantity', variableName: 'x' },
            { kind: 'quantity', variableName: 'y' },
          ],
          helpers: [],
          location: loc(6),
        },
      ],
      tables: [
        {
          id: tableId,
          localId: 't',
          invocationId: 'root',
          title: 'Cases',
          methodId,
          casesAxis: 'columns',
          inputs: ['x'],
          outputs: ['y'],
          cases: [{ heading: 'A', invocationId: 'root/a', sectionId: caseSec }],
          cells: [
            {
              caseInvocationId: 'root/a',
              heading: 'A',
              quantity: 'x',
              role: 'input',
              symbolId: xId,
              unit: '',
            },
            {
              caseInvocationId: 'root/a',
              heading: 'A',
              quantity: 'y',
              role: 'output',
              symbolId: yId,
              unit: '',
            },
          ],
          location: loc(8),
        },
      ],
      assets: [],
      versions: {
        pythonPackage: '0.1.0',
        pythonInterpreter: 'python3',
        pythonVersion: '3.12.0',
      },
    });
    expect(verifyExecution({ execution: base }).ok).toBe(true);

    const mutate = (fn: (draft: ExecutionPayload) => void) => {
      const copy = structuredClone(base);
      fn(copy);
      return codes(copy);
    };
    expect(
      mutate((e) => {
        e.methods = [
          {
            ...structuredClone(required(e.methods?.[0])),
            sourceHash: '0'.repeat(64),
          },
          required(e.methods?.[0]),
        ];
      }),
    ).toContain('DUPLICATE_METHOD_ID');
    expect(
      mutate((e) => {
        e.tables = [
          { ...structuredClone(required(e.tables?.[0])), cases: [], cells: [] },
          required(e.tables?.[0]),
        ];
      }),
    ).toContain('DUPLICATE_TABLE_ID');
    expect(
      mutate((e) => {
        required(e.cso.sections[0]).items.push({
          kind: 'method',
          id: methodId,
        });
      }),
    ).toContain('DUPLICATE_ITEM_ID');
    expect(
      mutate((e) => {
        required(e.cso.sections[0]).items.push({ kind: 'table', id: tableId });
      }),
    ).toContain('DUPLICATE_ITEM_ID');

    const method = required(base.methods?.[0]);
    const helper = {
      id: methodId,
      moduleId: mod,
      function: 'step',
      sourceHash: hash,
      revision: hash,
      parameterNames: method.parameterNames,
      outputNames: method.outputNames,
      quantities: method.quantities,
      content: method.content,
      helpers: [],
    };
    expect(
      mutate((e) => {
        required(e.methods?.[0]).helpers.push(structuredClone(helper));
      }),
    ).toContain('CALL_MAPPING_MISMATCH');
    expect(
      mutate((e) => {
        required(e.methods?.[0]).helpers.push({
          ...structuredClone(helper),
          id: 'helper-1',
          helpers: [structuredClone(helper)],
        });
      }),
    ).toContain('CALL_MAPPING_MISMATCH');

    expect(
      mutate((e) => {
        const table = required(e.tables?.[0]);
        table.inputs = ['x', 'x'];
        table.cells = [
          required(table.cells[0]),
          required(table.cells[0]),
          required(table.cells[1]),
        ];
      }),
    ).toContain('DUPLICATE_QUANTITY');
    expect(
      mutate((e) => {
        const table = required(e.tables?.[0]);
        table.outputs = ['y', 'y'];
        table.cells = [
          required(table.cells[0]),
          required(table.cells[1]),
          required(table.cells[1]),
        ];
      }),
    ).toContain('DUPLICATE_QUANTITY');
    expect(
      mutate((e) => {
        required(required(e.tables?.[0]).cells[0]).heading = 'WRONG';
      }),
    ).toContain('CELL_BINDING_MISMATCH');

    // Fix 1: parameter use location comparison must be key-order-independent.
    const reorderedSpan = structuredClone(base);
    const ySymbolItem = required(reorderedSpan.cso.sections[1]).items[1];
    if (ySymbolItem?.kind !== 'symbol') throw new Error('Expected y symbol');
    const y1Node = required(
      ySymbolItem.symbol.valueTree.nodes.find((n) => n.key === 'y1'),
    );
    y1Node.metadata = {
      parameterName: 'x',
      location: {
        end: { column: 10, line: 3 },
        start: { column: 0, line: 3 },
        moduleId: mod,
      },
    };
    expect(ExecutionPayloadSchema.safeParse(reorderedSpan).success).toBe(true);

    expect(
      mutate((e) => {
        const sym = required(e.cso.sections[1]).items[1];
        if (sym?.kind !== 'symbol') throw new Error('Expected y symbol');
        const node = required(
          sym.symbol.valueTree.nodes.find((n) => n.key === 'y1'),
        );
        node.metadata = {
          parameterName: 'x',
          location: { ...loc(3), extra: true },
        };
      }),
    ).toContain('INVALID_PARAMETER_USE');

    expect(
      mutate((e) => {
        const sym = required(e.cso.sections[1]).items[1];
        if (sym?.kind !== 'symbol') throw new Error('Expected y symbol');
        const node = required(
          sym.symbol.valueTree.nodes.find((n) => n.key === 'y1'),
        );
        node.metadata = { parameterName: 'x', location: loc(4) };
      }),
    ).toContain('INVALID_PARAMETER_USE');

    // Fix 8: method/table placement matching must not rely on ES2025 Set.prototype.symmetricDifference.
    const originalDescriptor = Object.getOwnPropertyDescriptor(
      Set.prototype,
      'symmetricDifference',
    );
    try {
      Reflect.deleteProperty(Set.prototype, 'symmetricDifference');
      expect(ExecutionPayloadSchema.safeParse(base).success).toBe(true);
      expect(
        mutate((e) => {
          required(e.cso.sections[0]).items = required(
            e.cso.sections[0],
          ).items.filter((item) => item.kind !== 'table');
        }),
      ).toContain('INCOMPATIBLE_CONTRACT');
      expect(
        mutate((e) => {
          required(e.cso.sections[0]).items = required(
            e.cso.sections[0],
          ).items.filter((item) => item.kind !== 'method');
        }),
      ).toContain('INCOMPATIBLE_CONTRACT');
    } finally {
      if (originalDescriptor) {
        Object.defineProperty(
          Set.prototype,
          'symmetricDifference',
          originalDescriptor,
        );
      }
    }
  });

  test('validates literal.draft against stored numeric values across CSO and symbolic nodes', () => {
    const withCsoDraft = (value: number, draft: string | undefined) => {
      const execution = makeExecution(value);
      const item = required(required(execution.cso.sections[0]).items[0]);
      if (item.kind !== 'symbol') throw new Error('Expected symbol');
      const node = required(item.symbol.valueTree.nodes[0]);
      if (draft === undefined) delete node.draft;
      else node.draft = draft;
      return codes(execution);
    };
    for (const [value, draft] of [
      [2, '2'],
      [2, '2.0'],
      [1e6, '1e6'],
      [-0, '-0.0'],
      [2, undefined],
    ] as const) {
      expect(withCsoDraft(value, draft)).toEqual([]);
    }
    for (const [value, draft] of [
      [2, '999'],
      [0, '-0'],
      [-0, '0'],
      [2, ''],
      [1000, '1_000'],
      [2, ' 2'],
    ] as const) {
      expect(withCsoDraft(value, draft)).toContain('LITERAL_DRAFT_MISMATCH');
    }

    const symbolicDraftCodes = (nodeOverride: Record<string, unknown>) => {
      const execution = makeExecution();
      const parsed = ExecutionPayloadSchema.safeParse({
        ...execution,
        methods: [
          {
            id: namespacedId('method', 'root', 'm'),
            localId: 'm',
            invocationId: 'root',
            title: 'M',
            moduleId: 'estimate.cso.py',
            function: 'calculate',
            sourceHash: 'a'.repeat(64),
            interfaceFingerprint: 'a'.repeat(64),
            revision: 'a'.repeat(64),
            parameterNames: [],
            outputNames: [],
            quantities: [
              {
                variableName: 'y',
                localId: 'y',
                kind: 'formula',
                role: 'output',
                selectionName: 'y',
                glyph: 'y',
                description: 'Y',
                unit: '',
                formulaText: '2',
                nodes: [
                  {
                    key: 'n1',
                    location: span('estimate.cso.py', 1),
                    mode: 'LITERAL',
                    ...nodeOverride,
                  },
                ],
              },
            ],
            content: [{ kind: 'quantity', variableName: 'y' }],
            helpers: [],
            checks: [
              {
                id: 'ck',
                targets: ['y'],
                explanation: 'check',
                predicateText: '2',
                nodes: [
                  {
                    key: 'c1',
                    location: span('estimate.cso.py', 2),
                    mode: 'LITERAL',
                    ...nodeOverride,
                  },
                ],
              },
            ],
            location: span('estimate.cso.py', 1),
          },
        ],
      });
      return parsed.success
        ? []
        : parsed.error.issues.flatMap((issue) =>
            issue.code === 'custom' && issue.path.at(-1) === 'draft'
              ? [
                  {
                    path: issue.path.join('.'),
                    code: issue.params?.diagnosticCode,
                  },
                ]
              : [],
          );
    };
    for (const override of [
      {
        literal: { kind: 'number', numericKind: 'int', value: 2 },
        draft: '999',
      },
      {
        literal: { kind: 'number', numericKind: 'float', value: 0 },
        draft: '-0',
      },
      { draft: '999' },
    ]) {
      expect(symbolicDraftCodes(override)).toEqual([
        {
          path: 'methods.0.quantities.0.nodes.0.draft',
          code: 'LITERAL_DRAFT_MISMATCH',
        },
        {
          path: 'methods.0.checks.0.nodes.0.draft',
          code: 'LITERAL_DRAFT_MISMATCH',
        },
      ]);
    }
    for (const override of [
      { literal: { kind: 'number', numericKind: 'int', value: 2 }, draft: '2' },
      {
        literal: { kind: 'number', numericKind: 'float', value: 2 },
        draft: '2.0',
      },
      {
        literal: { kind: 'number', numericKind: 'float', value: 1e6 },
        draft: '1e6',
      },
      { literal: { kind: 'number', numericKind: 'int', value: 2 } },
    ]) {
      expect(symbolicDraftCodes(override)).toEqual([]);
    }
  });

  test('parseExecutionResponse and verifyParsedExecution parse once while keeping verifyExecution fail-closed', () => {
    const rawResponse = {
      protocolVersion: '1',
      ok: true,
      diagnostics: [],
      execution: makeExecution(3),
    };
    const spy = vi.spyOn(ExecutionPayloadSchema, 'safeParse');
    try {
      const parsed = parseExecutionResponse(rawResponse);
      expect(parsed.success).toBe(true);
      if (!parsed.success || !parsed.data.ok) {
        throw new Error('Expected valid execution response');
      }
      spy.mockClear();

      // Pre-validated frozen payload skips redundant ExecutionPayloadSchema.safeParse.
      const frozenExecution = parsed.data.execution;
      expect(Object.isFrozen(frozenExecution)).toBe(true);
      expect(Object.isFrozen(frozenExecution.observations)).toBe(true);
      expect(Object.isFrozen(frozenExecution.observations[0])).toBe(true);
      expect(() => {
        (
          frozenExecution.observations[0] as unknown as {
            value: unknown;
          }
        ).value = Number.NaN;
      }).toThrow(TypeError);

      const firstReport = verifyExecution({
        execution: frozenExecution,
      });
      expect(spy).toHaveBeenCalledTimes(0);
      expect(firstReport.ok).toBe(true);

      // Frozen payload remains immutable, so repeated verification stays on the fast path.
      const secondReport = verifyExecution({
        execution: frozenExecution,
      });
      expect(spy).toHaveBeenCalledTimes(0);
      expect(secondReport).toEqual(firstReport);

      // Mutated clones are new object identities and must run full schema validation.
      spy.mockClear();
      const cloned = structuredClone(frozenExecution);
      (cloned.observations[0] as unknown as { value: unknown }).value =
        Number.NaN;
      const recheckReport = verifyExecution({ execution: cloned });
      expect(spy).toHaveBeenCalledTimes(1);
      expect(recheckReport.ok).toBe(false);
      expect(recheckReport.checks.executionValidity.status).toBe('failed');

      // Unparsed plain executions also validate normally and produce identical reports.
      spy.mockClear();
      const plainReport = verifyExecution({
        execution: structuredClone(frozenExecution),
      });
      expect(spy).toHaveBeenCalledTimes(1);
      expect(plainReport).toEqual(firstReport);

      // Forged/unparsed payloads passed to verifyExecution validate and fail closed.
      spy.mockClear();
      const forgedReport = verifyExecution({
        execution: { broken: true } as unknown as ExecutionPayload,
      });
      expect(spy).toHaveBeenCalledTimes(1);
      expect(forgedReport.ok).toBe(false);
      expect(forgedReport.checks.executionValidity.status).toBe('failed');

      // Shallowly frozen nested metadata objects still have all children traversed and frozen.
      const withShallowFrozen = makeExecution(3);
      const shallowNested = { line: 1, column: 0 };
      const shallowMeta = Object.freeze({ nested: shallowNested });
      const firstSectionItem = withShallowFrozen.cso.sections[0]?.items[0];
      if (firstSectionItem?.kind === 'symbol') {
        firstSectionItem.symbol.metadata = {
          ...(firstSectionItem.symbol.metadata ?? {}),
          extra: shallowMeta,
        };
      }
      const parsedShallow = parseExecutionResponse({
        protocolVersion: '1',
        ok: true,
        diagnostics: [],
        execution: withShallowFrozen,
      });
      expect(parsedShallow.success).toBe(true);
      if (!parsedShallow.success || !parsedShallow.data.ok) {
        throw new Error('Expected valid execution response');
      }
      expect(Object.isFrozen(shallowNested)).toBe(true);
      expect(() => {
        shallowNested.line = 999;
      }).toThrow(TypeError);
      spy.mockClear();
      expect(
        verifyExecution({ execution: parsedShallow.data.execution }).ok,
      ).toBe(true);
      expect(spy).toHaveBeenCalledTimes(0);

      // Exotic/non-plain values (TypedArray, Map, getter) inside z.unknown() metadata never throw
      // during parseExecutionResponse and stay off the fast path so verifyExecution re-validates.
      for (const exotic of [
        new Uint8Array([1, 2]),
        new Map([['a', 1]]),
        Object.defineProperty({}, 'dynamic', {
          enumerable: true,
          get() {
            return 1;
          },
        }),
      ]) {
        const withExotic = makeExecution(3);
        const item = withExotic.cso.sections[0]?.items[0];
        if (item?.kind === 'symbol') {
          item.symbol.metadata = {
            ...(item.symbol.metadata ?? {}),
            exotic,
          };
        }
        const parsedExotic = parseExecutionResponse({
          protocolVersion: '1',
          ok: true,
          diagnostics: [],
          execution: withExotic,
        });
        expect(parsedExotic.success).toBe(true);
        if (!parsedExotic.success || !parsedExotic.data.ok) {
          throw new Error('Expected valid execution response');
        }
        spy.mockClear();
        expect(
          verifyExecution({ execution: parsedExotic.data.execution }).ok,
        ).toBe(true);
        expect(spy).toHaveBeenCalledTimes(1);
      }
    } finally {
      spy.mockRestore();
    }
  });
});

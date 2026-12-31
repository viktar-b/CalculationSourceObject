import { describe, expect, test } from 'vitest';
import {
  BoundPreparedDocumentSchema,
  CalculationSourceObjectSchema,
  createSheetFromPreparedDocument,
  createSheetFromSourceSymbols,
  DocumentPreparationError,
  ExecutionPayloadSchema,
  HistoricalReviewSchema,
  namespacedId,
  PreparedDocumentSchema,
  prepareExecutionDocument,
  prepareLegacyDocument,
  SheetDocumentSchema,
  sourceClosureHash,
  tableCaseQualifier,
} from '../src/index.ts';
import {
  assertPlainJson,
  PlainJsonObjectSchema,
} from '../src/shared/plain-json.ts';

const hash = 'a'.repeat(64);
const moduleId = 'calc.cso.py';
const span = (line: number) => ({
  moduleId,
  start: { line, column: 0 },
  end: { line, column: 16 },
});

const buildExecution = () => {
  const manifest = [{ moduleId, sha256: hash }];
  const rootSection = namespacedId('section', 'root', 'main');
  const xId = namespacedId('symbol', 'root', 'x');
  const yId = namespacedId('symbol', 'root', 'y');
  const rawMetadata = JSON.parse(
    '{"purpose":"Core preparation check","__proto__":{"retained":true},"review":{"approved":true}}',
  );
  return ExecutionPayloadSchema.parse({
    cso: {
      schemaVersion: '1.0.0',
      title: 'Pure Core Preparation',
      source: { id: 'core-prep', metadata: rawMetadata },
      rootSectionIds: [rootSection],
      sections: [
        {
          id: rootSection,
          title: 'Main',
          metadata: {
            invocationId: 'root',
            localId: 'main',
            location: span(1),
            notes: 'Section note',
          },
          items: [
            {
              kind: 'symbol',
              symbol: {
                id: xId,
                glyph: 'x',
                description: 'Input length',
                unit: 'm',
                metadata: {
                  invocationId: 'root',
                  localId: 'x',
                  location: span(2),
                },
                valueTree: {
                  rootKey: 'x0',
                  result: { kind: 'number', value: 4, numericKind: 'int' },
                  nodes: [
                    {
                      key: 'x0',
                      mode: 'LITERAL',
                      literal: { kind: 'number', value: 4, numericKind: 'int' },
                    },
                  ],
                },
              },
            },
            {
              kind: 'symbol',
              symbol: {
                id: yId,
                glyph: 'y',
                description: 'Double length',
                unit: 'm',
                metadata: {
                  invocationId: 'root',
                  localId: 'y',
                  location: span(3),
                },
                valueTree: {
                  rootKey: 'mul',
                  result: { kind: 'number', value: 8, numericKind: 'int' },
                  nodes: [
                    {
                      key: 'mul',
                      mode: 'FUNCTION',
                      funcSpec: { id: 'fg.multiply' },
                      funcArgs: [{ key: 'lhs' }, { key: 'rhs' }],
                      result: { kind: 'number', value: 8, numericKind: 'int' },
                    },
                    {
                      key: 'lhs',
                      mode: 'SYMBOL',
                      symbol: { id: xId },
                      metadata: {
                        parameterName: 'x',
                        location: span(3),
                      },
                    },
                    {
                      key: 'rhs',
                      mode: 'LITERAL',
                      draft: '2',
                      literal: { kind: 'number', value: 2, numericKind: 'int' },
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
          invocationId: 'root',
          parameterName: 'x',
          symbolId: xId,
          numericType: 'int',
          unit: 'm',
          location: span(1),
          origin: { kind: 'local' },
        },
      ],
      outputDeclarations: [
        {
          invocationId: 'root',
          name: 'y',
          symbolId: yId,
          location: span(4),
          source: { kind: 'symbol', symbolId: yId },
        },
      ],
      outputs: [
        {
          invocationId: 'root',
          name: 'y',
          symbolId: yId,
          value: 8,
          numericKind: 'int',
          location: span(4),
          source: { kind: 'symbol', symbolId: yId },
        },
      ],
      uses: [
        {
          invocationId: 'root',
          parameterName: 'x',
          address: { symbolId: yId, nodeKey: 'lhs' },
          location: span(3),
        },
      ],
    },
    entry: {
      moduleId,
      function: 'calc',
      sourceHash: hash,
      invocationId: 'root',
      resolvedInputs: { x: 4 },
      resolvedInputKinds: { x: 'int' },
    },
    sourceManifest: manifest,
    sourceClosureHash: sourceClosureHash(manifest),
    invocations: [
      {
        id: 'root',
        moduleId,
        function: 'calc',
        resolvedInputs: { x: 4 },
        resolvedInputKinds: { x: 'int' },
        inputBindings: [
          {
            kind: 'entrySupplied',
            parameterName: 'x',
            parameterLocation: span(1),
            value: 4,
            numericKind: 'int',
          },
        ],
        symbols: [
          {
            kind: 'input',
            symbolId: xId,
            localId: 'x',
            variableName: 'x',
            definitionLocation: span(2),
            givenSource: { kind: 'parameter', parameterName: 'x' },
          },
          {
            kind: 'formula',
            symbolId: yId,
            localId: 'y',
            variableName: 'y',
            definitionLocation: span(3),
            address: { symbolId: yId, nodeKey: 'mul' },
          },
        ],
      },
    ],
    observations: [
      {
        symbolId: xId,
        invocationId: 'root',
        kind: 'input',
        definitionLocation: span(2),
        value: 4,
        numericKind: 'int',
      },
      {
        symbolId: yId,
        invocationId: 'root',
        kind: 'formula',
        definitionLocation: span(3),
        value: 8,
        numericKind: 'int',
      },
    ],
    assets: [],
    versions: {
      pythonPackage: '1.2.0',
      pythonInterpreter: 'python3',
      pythonVersion: '3.12.0',
    },
  });
};

describe('@cs-object/core pure document preparation (zero React dependency)', () => {
  test('prepares an execution document, preserves prototype-safe metadata, and builds a SheetDocument directly', () => {
    const execution = buildExecution();
    const document = prepareExecutionDocument({ execution, assets: [] });

    expect(PreparedDocumentSchema.safeParse(document).success).toBe(true);
    expect(
      BoundPreparedDocumentSchema.safeParse({ execution, document }).success,
    ).toBe(true);
    expect(document.invocations).toBeUndefined();
    expect(document.context).toEqual([
      {
        label: 'Purpose',
        path: '/sourceMetadata/purpose',
        value: {
          kind: 'text',
          path: '/sourceMetadata/purpose',
          value: 'Core preparation check',
        },
      },
    ]);
    expect(Object.hasOwn(document.sourceMetadata ?? {}, '__proto__')).toBe(
      true,
    );
    expect(Object.getPrototypeOf(document.sourceMetadata)).toBe(
      Object.prototype,
    );

    const sheet = createSheetFromPreparedDocument(document);
    expect(SheetDocumentSchema.safeParse(sheet).success).toBe(true);
    expect(sheet.symbols.map((symbol) => symbol.glyph)).toEqual(['x', 'y']);

    const symbolOnlySheet = createSheetFromSourceSymbols({
      id: 'direct-symbols',
      symbols: document.sections[0].items.flatMap((item) =>
        item.kind === 'symbol' ? [item.symbol] : [],
      ),
    });
    expect(SheetDocumentSchema.safeParse(symbolOnlySheet).success).toBe(true);
    expect(symbolOnlySheet.symbols).toHaveLength(2);
  });

  test('prepares a legacy document directly in core and rejects non-JSON extension fields', () => {
    const cso = CalculationSourceObjectSchema.parse({
      schemaVersion: '1.0.0',
      title: 'Legacy Pure Core',
      source: {
        id: 'legacy-core',
        metadata: { purpose: 'Legacy description' },
      },
      rootSectionIds: ['sec-1'],
      sections: [
        {
          id: 'sec-1',
          title: 'Overview',
          items: [
            {
              kind: 'symbol',
              symbol: {
                id: 'len',
                glyph: 'L',
                description: 'Span',
                unit: 'm',
                valueTree: {
                  rootKey: 'v',
                  result: { kind: 'number', value: 5 },
                  nodes: [
                    {
                      key: 'v',
                      mode: 'LITERAL',
                      literal: { kind: 'number', value: 5 },
                    },
                  ],
                },
              },
            },
          ],
        },
      ],
    });

    const prepared = prepareLegacyDocument({
      cso,
      fixtureId: 'legacy-core',
      fixtureSha256: hash,
      assets: [],
      manifest: { manifestVersion: '1', entries: [] },
    });
    expect(PreparedDocumentSchema.safeParse(prepared).success).toBe(true);
    expect(prepared.context[0]?.label).toBe('Purpose');

    const badCso = structuredClone(cso);
    badCso.source.metadata = { created: new Date() };
    let caught: unknown;
    try {
      prepareLegacyDocument({
        cso: badCso,
        fixtureId: 'legacy-core',
        fixtureSha256: hash,
        assets: [],
        manifest: { manifestVersion: '1', entries: [] },
      });
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(DocumentPreparationError);
    if (caught instanceof DocumentPreparationError) {
      expect(caught.diagnostics[0]?.code).toBe('NON_JSON_DOCUMENT_FIELD');
    }
  });

  test('consolidates prototype-safe plain-JSON validation while preserving HistoricalReviewSchema diagnostics', () => {
    const protoJson = JSON.parse('{"__proto__":{"safe":true},"count":3}');
    const parsed = PlainJsonObjectSchema.parse(protoJson);
    expect(Object.hasOwn(parsed, '__proto__')).toBe(true);
    expect(Object.getPrototypeOf(parsed)).toBe(Object.prototype);

    expect(PlainJsonObjectSchema.safeParse(new Date()).success).toBe(false);
    expect(PlainJsonObjectSchema.safeParse({ bad: Number.NaN }).success).toBe(
      false,
    );

    const badHistorical = HistoricalReviewSchema.safeParse({
      scope: 'historical',
      originalSource: { id: 'x', sha256: hash, format: 'test' },
      attribution: 'Historical',
      originalFields: new Date(),
    });
    expect(badHistorical.success).toBe(false);
    if (!badHistorical.success) {
      expect(badHistorical.error.issues[0]?.code).toBe('custom');
      expect(
        badHistorical.error.issues[0]?.code === 'custom'
          ? badHistorical.error.issues[0].params?.diagnosticCode
          : undefined,
      ).toBe('INVALID_HISTORICAL_FIELDS');
    }

    const cyclic: Record<string, unknown> = {};
    cyclic.self = cyclic;
    expect(() =>
      assertPlainJson(cyclic, '/root', (msg) => {
        throw new Error(msg);
      }),
    ).toThrow(/finite JSON values without cycles/);

    const sparse = new Array<number>(2);
    sparse[1] = 1;
    expect(() =>
      assertPlainJson(sparse, '/arr', (msg) => {
        throw new Error(msg);
      }),
    ).toThrow(/dense/);
  });

  test('exports tableCaseQualifier directly from core', () => {
    const execution = buildExecution();
    const firstItem = execution.cso.sections[0]?.items[0];
    if (firstItem?.kind !== 'symbol') throw new Error('Expected symbol');
    expect(
      tableCaseQualifier('root/case_one', [
        {
          ...firstItem.symbol,
          metadata: {
            invocationId: 'root/case_one',
            glyphScope: 'case_one',
          },
        },
      ]),
    ).toBe('co');
  });

  test('emits prepared invocations for composed child calls with source hashes, root sections, and resolved inputs', () => {
    const childHash = 'b'.repeat(64);
    const childModuleId = 'clauses/yield_strength.cso.py';
    const childSpan = (line: number) => ({
      moduleId: childModuleId,
      start: { line, column: 0 },
      end: { line, column: 16 },
    });
    const rootSection = namespacedId('section', 'root', 'main');
    const webSection = namespacedId('section', 'root/web_mat', 'yield');
    const flangeSection = namespacedId('section', 'root/flange_mat', 'yield');
    const xId = namespacedId('symbol', 'root', 'x');
    const webFyId = namespacedId('symbol', 'root/web_mat', 'fy');
    const flangeFyId = namespacedId('symbol', 'root/flange_mat', 'fy');
    const manifest = [
      { moduleId, sha256: hash },
      { moduleId: childModuleId, sha256: childHash },
    ];
    const execution = ExecutionPayloadSchema.parse({
      cso: {
        schemaVersion: '1.0.0',
        title: 'Composed Beam Check',
        source: { id: 'composed-check', metadata: {} },
        rootSectionIds: [rootSection],
        sections: [
          {
            id: rootSection,
            title: 'Assembly',
            metadata: {
              invocationId: 'root',
              localId: 'main',
              location: span(1),
            },
            items: [
              {
                kind: 'symbol',
                symbol: {
                  id: xId,
                  glyph: 't',
                  description: 'Thickness',
                  unit: 'mm',
                  metadata: {
                    invocationId: 'root',
                    localId: 'x',
                    location: span(2),
                  },
                  valueTree: {
                    rootKey: 'x0',
                    result: { kind: 'number', value: 10, numericKind: 'int' },
                    nodes: [
                      {
                        key: 'x0',
                        mode: 'LITERAL',
                        literal: {
                          kind: 'number',
                          value: 10,
                          numericKind: 'int',
                        },
                      },
                    ],
                  },
                },
              },
              { kind: 'section', id: webSection },
              { kind: 'section', id: flangeSection },
            ],
          },
          {
            id: webSection,
            title: 'Web yield strength',
            metadata: {
              invocationId: 'root/web_mat',
              localId: 'yield',
              location: childSpan(1),
            },
            items: [
              {
                kind: 'symbol',
                symbol: {
                  id: webFyId,
                  glyph: 'f_{y,w}',
                  description: 'Web yield strength',
                  unit: 'MPa',
                  metadata: {
                    invocationId: 'root/web_mat',
                    localId: 'fy',
                    location: childSpan(2),
                  },
                  valueTree: {
                    rootKey: 'w0',
                    result: { kind: 'number', value: 355, numericKind: 'int' },
                    nodes: [
                      {
                        key: 'w0',
                        mode: 'LITERAL',
                        literal: {
                          kind: 'number',
                          value: 355,
                          numericKind: 'int',
                        },
                      },
                    ],
                  },
                },
              },
            ],
          },
          {
            id: flangeSection,
            title: 'Flange yield strength',
            metadata: {
              invocationId: 'root/flange_mat',
              localId: 'yield',
              location: childSpan(1),
            },
            items: [
              {
                kind: 'symbol',
                symbol: {
                  id: flangeFyId,
                  glyph: 'f_{y,f}',
                  description: 'Flange yield strength',
                  unit: 'MPa',
                  metadata: {
                    invocationId: 'root/flange_mat',
                    localId: 'fy',
                    location: childSpan(2),
                  },
                  valueTree: {
                    rootKey: 'f0',
                    result: { kind: 'number', value: 345, numericKind: 'int' },
                    nodes: [
                      {
                        key: 'f0',
                        mode: 'LITERAL',
                        literal: {
                          kind: 'number',
                          value: 345,
                          numericKind: 'int',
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
      entry: {
        moduleId,
        function: 'calc',
        sourceHash: hash,
        invocationId: 'root',
        resolvedInputs: { thickness: 10 },
        resolvedInputKinds: { thickness: 'int' },
      },
      sourceManifest: manifest,
      sourceClosureHash: sourceClosureHash(manifest),
      invocations: [
        {
          id: 'root',
          moduleId,
          function: 'calc',
          resolvedInputs: { thickness: 10 },
          resolvedInputKinds: { thickness: 'int' },
          inputBindings: [
            {
              kind: 'entrySupplied',
              parameterName: 'thickness',
              parameterLocation: span(1),
              value: 10,
              numericKind: 'int',
            },
          ],
          symbols: [
            {
              kind: 'input',
              symbolId: xId,
              localId: 'x',
              variableName: 'thickness',
              definitionLocation: span(2),
              givenSource: { kind: 'parameter', parameterName: 'thickness' },
            },
          ],
        },
        {
          id: 'root/web_mat',
          parentInvocationId: 'root',
          callBindingName: 'web_mat',
          callSite: span(4),
          moduleId: childModuleId,
          function: 'calculate',
          resolvedInputs: { thickness: 10, steel_grade: 355 },
          resolvedInputKinds: { thickness: 'int', steel_grade: 'int' },
          inputBindings: [
            {
              kind: 'callerLiteral',
              parameterName: 'thickness',
              parameterLocation: childSpan(1),
              callerLocation: span(4),
              value: 10,
              numericKind: 'int',
            },
            {
              kind: 'callerLiteral',
              parameterName: 'steel_grade',
              parameterLocation: childSpan(1),
              callerLocation: span(4),
              value: 355,
              numericKind: 'int',
            },
          ],
          symbols: [
            {
              kind: 'constant',
              symbolId: webFyId,
              localId: 'fy',
              variableName: 'fy',
              definitionLocation: childSpan(2),
              literal: {
                value: 355,
                numericKind: 'int',
                location: childSpan(2),
              },
            },
          ],
        },
        {
          id: 'root/flange_mat',
          parentInvocationId: 'root',
          callBindingName: 'flange_mat',
          callSite: span(5),
          moduleId: childModuleId,
          function: 'calculate',
          resolvedInputs: { thickness: 16, steel_grade: 355 },
          resolvedInputKinds: { thickness: 'int', steel_grade: 'int' },
          inputBindings: [
            {
              kind: 'callerLiteral',
              parameterName: 'thickness',
              parameterLocation: childSpan(1),
              callerLocation: span(5),
              value: 16,
              numericKind: 'int',
            },
            {
              kind: 'callerLiteral',
              parameterName: 'steel_grade',
              parameterLocation: childSpan(1),
              callerLocation: span(5),
              value: 355,
              numericKind: 'int',
            },
          ],
          symbols: [
            {
              kind: 'constant',
              symbolId: flangeFyId,
              localId: 'fy',
              variableName: 'fy',
              definitionLocation: childSpan(2),
              literal: {
                value: 345,
                numericKind: 'int',
                location: childSpan(2),
              },
            },
          ],
        },
      ],
      observations: [
        {
          symbolId: xId,
          invocationId: 'root',
          kind: 'input',
          definitionLocation: span(2),
          value: 10,
          numericKind: 'int',
        },
        {
          symbolId: webFyId,
          invocationId: 'root/web_mat',
          kind: 'constant',
          definitionLocation: childSpan(2),
          value: 355,
          numericKind: 'int',
        },
        {
          symbolId: flangeFyId,
          invocationId: 'root/flange_mat',
          kind: 'constant',
          definitionLocation: childSpan(2),
          value: 345,
          numericKind: 'int',
        },
      ],
      assets: [],
      versions: {
        pythonPackage: '1.2.0',
        pythonInterpreter: 'python3',
        pythonVersion: '3.12.0',
      },
    });

    const document = prepareExecutionDocument({ execution, assets: [] });
    expect(PreparedDocumentSchema.safeParse(document).success).toBe(true);
    expect(
      BoundPreparedDocumentSchema.safeParse({ execution, document }).success,
    ).toBe(true);
    expect(document.invocations).toEqual([
      {
        id: 'root/web_mat',
        parentInvocationId: 'root',
        callBindingName: 'web_mat',
        moduleId: childModuleId,
        function: 'calculate',
        sourceHash: childHash,
        rootSectionId: webSection,
        inputs: { thickness: 10, steel_grade: 355 },
      },
      {
        id: 'root/flange_mat',
        parentInvocationId: 'root',
        callBindingName: 'flange_mat',
        moduleId: childModuleId,
        function: 'calculate',
        sourceHash: childHash,
        rootSectionId: flangeSection,
        inputs: { thickness: 16, steel_grade: 355 },
      },
    ]);
  });
});

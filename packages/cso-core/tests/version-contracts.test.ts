import { describe, expect, test } from 'vitest';
import {
  CalculationSourceObjectSchema,
  ExecutionResponseSchema,
  PreparedDocumentSchema,
  createSheetFromCalculationSourceObject,
  namespacedId,
  sheetLiteralToDisplayString,
  sourceClosureHash,
} from '../src/index.ts';

const HASH = 'a'.repeat(64);

const baseCso = (
  schemaVersion: '1.0.0' | '1.1.0' | '1.2.0' | '1.3.0',
  options: { readonly comparison?: boolean; readonly external?: boolean } = {},
) => ({
  schemaVersion,
  title: 'Version check',
  source: {
    id: 'ver',
    metadata: {},
    ...(options.external ? { externalMethods: true as const } : {}),
  },
  rootSectionIds: ['s'],
  sections: [
    {
      id: 's',
      title: 'Root',
      items: [
        ...(options.comparison ? [{ kind: 'method' as const, id: 'm1' }] : []),
        {
          kind: 'symbol' as const,
          symbol: {
            id: 'x',
            glyph: 'x',
            valueTree: {
              rootKey: 'n1',
              nodes: [
                {
                  key: 'n1',
                  mode: 'LITERAL' as const,
                  literal: { kind: 'number' as const, value: 1 },
                },
              ],
            },
          },
        },
      ],
    },
  ],
});

const basePreparedDocument = (
  documentVersion: string,
  options: { readonly comparison?: boolean; readonly external?: boolean } = {},
) => ({
  documentVersion,
  title: 'Doc version check',
  context: [],
  source: {
    kind: 'legacy' as const,
    fixtureId: 'fix',
    fixtureSha256: HASH,
  },
  rootSectionIds: ['s'],
  sections: [
    {
      id: 's',
      title: 'Root',
      sourcePlacementId: 'p0',
      context: [],
      items: [
        ...(options.comparison
          ? [
              {
                kind: 'method' as const,
                id: 'm1',
                title: 'M',
                sourcePlacementId: 'p1',
                context: [],
                functionIdentity: {
                  moduleId: 'm.cso.py',
                  function: 'f',
                  sourceHash: HASH,
                  revision: HASH,
                },
                quantities: [
                  {
                    selectionName: 'x',
                    role: 'input' as const,
                    glyph: 'x',
                    description: 'X',
                    unit: '',
                    formulaText: 'x',
                    symbolId: 'mx',
                  },
                ],
                content: [
                  {
                    kind: 'quantity' as const,
                    selectionName: 'x',
                    role: 'input' as const,
                    glyph: 'x',
                    description: 'X',
                    unit: '',
                    formulaText: 'x',
                    symbolId: 'mx',
                  },
                ],
                helpers: [],
                symbols: [
                  {
                    id: 'mx',
                    glyph: 'x',
                    valueTree: {
                      rootKey: 'n1',
                      nodes: [
                        {
                          key: 'n1',
                          mode: 'LITERAL' as const,
                          literal: { kind: 'empty' as const },
                        },
                      ],
                    },
                  },
                ],
              },
            ]
          : []),
        ...(options.external
          ? [
              {
                kind: 'externalCall' as const,
                id: 'ext1',
                title: 'Ext',
                sourcePlacementId: 'p2',
                context: [],
                call: {
                  id: 'root/ext',
                  parentInvocationId: 'root',
                  callBindingName: 'ext',
                  callSite: {
                    moduleId: 'm.cso.py',
                    start: { line: 1, column: 0 },
                    end: { line: 1, column: 5 },
                  },
                  description: 'External',
                  declaration: {
                    moduleId: 'm.cso.py',
                    name: 'ext',
                    fingerprint: HASH,
                    location: {
                      moduleId: 'm.cso.py',
                      start: { line: 1, column: 0 },
                      end: { line: 1, column: 5 },
                    },
                    interface: {
                      name: 'ext',
                      path: 'ext.py',
                      function: 'run',
                      description: 'External',
                      inputs: [],
                      defaults: [],
                      outputs: [
                        [
                          'y',
                          'float' as const,
                          {
                            glyph: 'y',
                            description: 'Y',
                            unit: '',
                            comment: '',
                          },
                        ],
                      ],
                    },
                  },
                  adapter: {
                    moduleId: 'ext.py',
                    function: 'run',
                    sha256: HASH,
                  },
                  inputs: [],
                  outputs: [
                    {
                      name: 'y',
                      symbolId: 'y',
                      numericType: 'float' as const,
                      value: 1,
                      numericKind: 'float' as const,
                    },
                  ],
                  warnings: [],
                },
              },
            ]
          : []),
      ],
    },
  ],
  detachedSymbols: [],
  assets: [],
  historicalReviews: [],
});

const baseExecutionResponse = (
  protocolVersion: '1' | '2' | '3' | '4' | '5',
  options: { readonly authoring?: boolean } = {},
) => {
  const mod = 'calc.cso.py';
  const manifest = [{ moduleId: mod, sha256: HASH }];
  const xId = namespacedId('symbol', 'root', 'x');
  const secId = namespacedId('section', 'root', 's');
  const loc = {
    moduleId: mod,
    start: { line: 1, column: 0 },
    end: { line: 1, column: 10 },
  };
  return {
    protocolVersion,
    ok: true as const,
    diagnostics: [],
    execution: {
      cso: {
        schemaVersion: '1.0.0' as const,
        title: 'Calc',
        source: { id: 'calc', metadata: {} },
        rootSectionIds: [secId],
        sections: [
          {
            id: secId,
            title: 'Root',
            metadata: { invocationId: 'root', localId: 's', location: loc },
            items: [
              {
                kind: 'symbol' as const,
                metadata: { invocationId: 'root', localId: 'x', location: loc },
                symbol: {
                  id: xId,
                  glyph: 'x',
                  unit: '',
                  metadata: {
                    invocationId: 'root',
                    localId: 'x',
                    location: loc,
                  },
                  valueTree: {
                    rootKey: 'n1',
                    result: {
                      kind: 'number' as const,
                      numericKind: 'int' as const,
                      value: 1,
                    },
                    nodes: [
                      {
                        key: 'n1',
                        mode: 'LITERAL' as const,
                        literal: {
                          kind: 'number' as const,
                          numericKind: 'int' as const,
                          value: 1,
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
      ...(options.authoring
        ? {
            authoring: {
              version: '2' as const,
              parameters: [],
              uses: [],
              outputDeclarations: [
                {
                  invocationId: 'root',
                  name: 'x',
                  symbolId: xId,
                  source: { kind: 'symbol' as const, symbolId: xId },
                  location: loc,
                },
              ],
              outputs: [
                {
                  invocationId: 'root',
                  name: 'x',
                  symbolId: xId,
                  value: 1,
                  numericKind: 'int' as const,
                  source: { kind: 'symbol' as const, symbolId: xId },
                  location: loc,
                },
              ],
            },
          }
        : {}),
      entry: {
        moduleId: mod,
        function: 'calc',
        sourceHash: HASH,
        invocationId: 'root' as const,
        resolvedInputs: {},
        resolvedInputKinds: {},
      },
      sourceManifest: manifest,
      sourceClosureHash: sourceClosureHash(manifest),
      invocations: [
        {
          id: 'root' as const,
          moduleId: mod,
          function: 'calc',
          resolvedInputs: {},
          resolvedInputKinds: {},
          inputBindings: [],
          symbols: [
            {
              symbolId: xId,
              localId: 'x',
              variableName: 'x',
              definitionLocation: loc,
              kind: 'constant' as const,
              literal: { value: 1, numericKind: 'int' as const, location: loc },
            },
          ],
        },
      ],
      observations: [
        {
          symbolId: xId,
          invocationId: 'root',
          kind: 'constant' as const,
          value: 1,
          numericKind: 'int' as const,
          definitionLocation: loc,
        },
      ],
      assets: [],
      versions: {
        pythonPackage: '1.2.0',
        pythonInterpreter: 'python3',
        pythonVersion: '3.14.0',
      },
    },
  };
};

describe('version-mismatch contract diagnostics', () => {
  test('CalculationSourceObjectSchema distinguishes 1.0.0, 1.1.0, 1.2.0, and 1.3.0 mismatches', () => {
    const cases: {
      readonly label: string;
      readonly input: ReturnType<typeof baseCso>;
      readonly expectedPattern: RegExp;
    }[] = [
      {
        label: '1.0.0 with comparison items',
        input: baseCso('1.0.0', { comparison: true }),
        expectedPattern:
          /method or table items require schema 1\.1\.0.*1\.0\.0/i,
      },
      {
        label: '1.1.0 without comparison items',
        input: baseCso('1.1.0'),
        expectedPattern:
          /Schema 1\.1\.0 comparison documents must place method or table/i,
      },
      {
        label: '1.0.0 with external methods',
        input: baseCso('1.0.0', { external: true }),
        expectedPattern:
          /External-call documents require schema 1\.2\.0.*1\.0\.0/i,
      },
      {
        label: '1.2.0 without external evidence',
        input: baseCso('1.2.0'),
        expectedPattern:
          /Schema 1\.2\.0 requires external-call or external-method/i,
      },
      {
        label: '1.3.0 without comparison items',
        input: baseCso('1.3.0'),
        expectedPattern:
          /Boolean comparison documents using schema 1\.3\.0 must place method or table/i,
      },
    ];

    for (const { label, input, expectedPattern } of cases) {
      const parsed = CalculationSourceObjectSchema.safeParse(input);
      expect(parsed.success, label).toBe(false);
      if (parsed.success) continue;
      const issue = parsed.error.issues.find(
        (item) => item.path.join('.') === 'schemaVersion',
      );
      expect(issue, label).toBeDefined();
      expect(
        issue?.code === 'custom' ? issue.params?.diagnosticCode : undefined,
        label,
      ).toBe('INCOMPATIBLE_CONTRACT');
      expect(issue?.message, label).toMatch(expectedPattern);
    }
  });

  test('createSheetFromCalculationSourceObject distinguishes CSO 1.2.0 external vs 1.3.0 Boolean rejections', () => {
    const externalCso = CalculationSourceObjectSchema.parse(
      baseCso('1.2.0', { external: true }),
    );
    expect(() =>
      createSheetFromCalculationSourceObject(externalCso, {
        id: 'ext',
        label: 'Ext',
      }),
    ).toThrow(/External-call evidence \(CSO 1\.2\.0\)/u);

    const booleanCso = CalculationSourceObjectSchema.parse(
      baseCso('1.3.0', { comparison: true }),
    );
    expect(() =>
      createSheetFromCalculationSourceObject(booleanCso, {
        id: 'bool',
        label: 'Bool',
      }),
    ).toThrow(/Boolean comparison evidence \(CSO 1\.3\.0\)/u);
  });

  test('PreparedDocumentSchema names the mismatched feature set for versions 2, 4, and 6', () => {
    const unsupported = PreparedDocumentSchema.safeParse(
      basePreparedDocument('3'),
    );
    expect(unsupported.success).toBe(false);
    if (!unsupported.success) {
      expect(unsupported.error.issues[0]?.message).toMatch(
        /"2" \(standard\), "4" \(external-call\), or "6" \(comparison\/method\/table\)/,
      );
    }

    const standardMarked4 = PreparedDocumentSchema.safeParse(
      basePreparedDocument('4'),
    );
    expect(standardMarked4.success).toBe(false);
    if (!standardMarked4.success) {
      const issue = standardMarked4.error.issues.find(
        (item) => item.path.join('.') === 'documentVersion',
      );
      expect(
        issue?.code === 'custom' ? issue.params?.diagnosticCode : undefined,
      ).toBe('INCOMPATIBLE_CONTRACT');
      expect(issue?.message).toMatch(/Standard documents.*version "2".*"4"/i);
    }

    const externalMarked2 = PreparedDocumentSchema.safeParse(
      basePreparedDocument('2', { external: true }),
    );
    expect(externalMarked2.success).toBe(false);
    if (!externalMarked2.success) {
      const issue = externalMarked2.error.issues.find(
        (item) => item.path.join('.') === 'documentVersion',
      );
      expect(
        issue?.code === 'custom' ? issue.params?.diagnosticCode : undefined,
      ).toBe('INCOMPATIBLE_CONTRACT');
      expect(issue?.message).toMatch(
        /External-call documents.*version "4".*"2"/i,
      );
    }

    const comparisonMarked4 = PreparedDocumentSchema.safeParse(
      basePreparedDocument('4', { comparison: true }),
    );
    expect(comparisonMarked4.success).toBe(false);
    if (!comparisonMarked4.success) {
      const issue = comparisonMarked4.error.issues.find(
        (item) => item.path.join('.') === 'documentVersion',
      );
      expect(
        issue?.code === 'custom' ? issue.params?.diagnosticCode : undefined,
      ).toBe('INCOMPATIBLE_CONTRACT');
      expect(issue?.message).toMatch(/Comparison documents.*version "6".*"4"/i);
    }
  });

  test('ExecutionResponseSchema distinguishes protocolVersion 1 through 5 mismatches', () => {
    const legacyWithAuthoring = ExecutionResponseSchema.safeParse(
      baseExecutionResponse('1', { authoring: true }),
    );
    expect(legacyWithAuthoring.success).toBe(false);
    if (!legacyWithAuthoring.success) {
      expect(legacyWithAuthoring.error.issues[0]?.message).toMatch(
        /Protocol version "1".*without authoring evidence/,
      );
    }

    const v2WithoutAuthoring = ExecutionResponseSchema.safeParse(
      baseExecutionResponse('2', { authoring: false }),
    );
    expect(v2WithoutAuthoring.success).toBe(false);
    if (!v2WithoutAuthoring.success) {
      expect(v2WithoutAuthoring.error.issues[0]?.message).toMatch(
        /Protocol version "2" requires authoring evidence/,
      );
    }

    for (const [protocolVersion, expectedPattern] of [
      [
        '3',
        /protocol version "3" requires method or table comparison evidence/i,
      ],
      ['4', /protocol version "4" requires external-call evidence/i],
      [
        '5',
        /protocol version "5" requires Boolean table declarations \(CSO 1\.3\.0\)/i,
      ],
    ] as const) {
      const parsed = ExecutionResponseSchema.safeParse(
        baseExecutionResponse(protocolVersion, { authoring: true }),
      );
      expect(parsed.success, `protocol ${protocolVersion}`).toBe(false);
      if (parsed.success) continue;
      const issue = parsed.error.issues.find(
        (item) =>
          item.path.join('.') === 'protocolVersion' &&
          item.code === 'custom' &&
          item.params?.diagnosticCode === 'INCOMPATIBLE_CONTRACT',
      );
      expect(issue, `protocol ${protocolVersion}`).toBeDefined();
      expect(issue?.message, `protocol ${protocolVersion}`).toMatch(
        expectedPattern,
      );
    }
  });

  test('sheetLiteralToDisplayString handles null, undefined, and empty literals consistently', () => {
    expect(sheetLiteralToDisplayString(null)).toBe('NaN');
    expect(sheetLiteralToDisplayString(undefined)).toBe('NaN');
    expect(sheetLiteralToDisplayString({ kind: 'empty' })).toBe('NaN');
    expect(sheetLiteralToDisplayString({ kind: 'boolean', value: true })).toBe(
      'true',
    );
  });
});

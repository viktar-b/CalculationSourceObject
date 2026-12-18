import { describe, expect, it } from 'vitest';
import type { z } from 'zod';
import {
  AuthoringEvidenceSchema,
  CalculationSourceSymbolSchema,
  ExecutionPayloadSchema,
  PreparedDocumentSchema,
  SheetSymbolSchema,
  collectSheetSymbolDependencies,
  createSheetFromCalculationSourceObject,
  formatNumerical,
  getFunctionBinaryOperatorById,
  getFunctionSpec,
  groupThousands,
  namespacedId,
  referencedSymbolIds,
  reproduceBranches,
  reproduceSheetBranches,
  sourceClosureHash,
  usedSymbolIds,
  type InputBounds,
  type InputChoice,
  type NumericKind,
  type SheetSymbol,
  type SheetValueNode,
} from '../src/index.ts';

const THIN = '\u2009';

const customCodes = (result: z.ZodSafeParseResult<unknown>): string[] =>
  result.success
    ? []
    : result.error.issues.flatMap((issue) =>
        issue.code === 'custom' &&
        typeof issue.params?.diagnosticCode === 'string'
          ? [issue.params.diagnosticCode]
          : [],
      );

const span = (moduleId: string, line: number) => ({
  moduleId,
  start: { line, column: 0 },
  end: { line, column: 10 },
});

function makeRootExecution({
  value = 2,
  numericType = 'float',
  paramChoices,
  symbolChoices,
  paramBounds,
  symbolBounds,
}: {
  value?: number;
  numericType?: NumericKind;
  paramChoices?: InputChoice[];
  symbolChoices?: InputChoice[];
  paramBounds?: InputBounds;
  symbolBounds?: InputBounds;
}) {
  const mod = 'calc.cso.py';
  const hash = 'a'.repeat(64);
  const wId = namespacedId('symbol', 'root', 'w');
  const rootSec = namespacedId('section', 'root', 's');
  return {
    cso: {
      schemaVersion: '1.0.0' as const,
      title: 'Root choices',
      source: { id: 'root-choices', metadata: {} },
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
                ...(symbolChoices !== undefined
                  ? { choices: symbolChoices }
                  : {}),
                ...(symbolBounds !== undefined ? { bounds: symbolBounds } : {}),
                valueTree: {
                  rootKey: 'n1',
                  result: {
                    kind: 'number' as const,
                    value,
                    numericKind: numericType,
                  },
                  nodes: [
                    {
                      key: 'n1',
                      mode: 'LITERAL' as const,
                      literal: {
                        kind: 'number' as const,
                        value,
                        numericKind: numericType,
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
      version: '2' as const,
      parameters: [
        {
          invocationId: 'root',
          parameterName: 'w',
          symbolId: wId,
          numericType,
          unit: 'mm',
          ...(paramChoices !== undefined ? { choices: paramChoices } : {}),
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
          numericKind: numericType,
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
      resolvedInputKinds: { w: numericType },
    },
    sourceManifest: [{ moduleId: mod, sha256: hash }],
    sourceClosureHash: sourceClosureHash([{ moduleId: mod, sha256: hash }]),
    invocations: [
      {
        id: 'root' as const,
        moduleId: mod,
        function: 'main',
        resolvedInputs: { w: value },
        resolvedInputKinds: { w: numericType },
        inputBindings: [
          {
            kind: 'entrySupplied' as const,
            parameterName: 'w',
            parameterLocation: span(mod, 1),
            value,
            numericKind: numericType,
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
        numericKind: numericType,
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

describe('groupThousands and formatNumerical', () => {
  it('groups only 5+ integer digits with thin space and preserves leading minus', () => {
    expect(groupThousands('0')).toBe('0');
    expect(groupThousands('-0')).toBe('-0');
    expect(groupThousands('9999')).toBe('9999');
    expect(groupThousands('-9999')).toBe('-9999');
    expect(groupThousands('10000')).toBe(`10${THIN}000`);
    expect(groupThousands('-10000')).toBe(`-10${THIN}000`);
    expect(groupThousands('210000')).toBe(`210${THIN}000`);
    expect(groupThousands('1234567')).toBe(`1${THIN}234${THIN}567`);
    expect(groupThousands('-1234567')).toBe(`-1${THIN}234${THIN}567`);
  });

  it('formats special values, exponential ranges, and grouped trimmed decimals', () => {
    expect(formatNumerical(Number.NaN)).toBe('NaN');
    expect(formatNumerical(Number.POSITIVE_INFINITY)).toBe('Infinity');
    expect(formatNumerical(Number.NEGATIVE_INFINITY)).toBe('-Infinity');
    expect(formatNumerical(0)).toBe('0');
    expect(formatNumerical(-0)).toBe('0');

    expect(formatNumerical(1_234_000)).toBe('(1.234e+6)');
    expect(formatNumerical(1_000_000)).toBe('(1e+6)');
    expect(formatNumerical(-1_230_000)).toBe('(-1.23e+6)');
    expect(formatNumerical(9e-5)).toBe('(9e-5)');
    expect(formatNumerical(1.234e-5)).toBe('(1.234e-5)');
    expect(formatNumerical(-1e-6)).toBe('(-1e-6)');

    expect(formatNumerical(210_000)).toBe(`210${THIN}000`);
    expect(formatNumerical(-100_000.6)).toBe(`-100${THIN}001`);
    expect(formatNumerical(80_769.2)).toBe(`80${THIN}769.2`);
    expect(formatNumerical(10_000)).toBe(`10${THIN}000`);

    expect(formatNumerical(9999.999)).toBe(`10${THIN}000`);
    expect(formatNumerical(-9999.999)).toBe(`-10${THIN}000`);
    expect(formatNumerical(9999.5)).toBe('9999.5');
    expect(formatNumerical(12.34)).toBe('12.34');
    expect(formatNumerical(5)).toBe('5');

    expect(formatNumerical(0.3)).toBe('0.3');
    expect(formatNumerical(0.34)).toBe('0.34');
    expect(formatNumerical(0.20133)).toBe('0.20133');
    expect(formatNumerical(-0.00444)).toBe('-0.00444');
    expect(formatNumerical(0.0001)).toBe('0.0001');
    expect(formatNumerical(0.999999)).toBe('1');
  });
});

describe('minus glyphs', () => {
  it('uses Unicode minus for fg.subtract and fg.uminus display glyphs while keeping ASCII plaintext', () => {
    const subtract = getFunctionSpec('fg.subtract');
    const subtractOp = getFunctionBinaryOperatorById('fg.subtract');
    const uminus = getFunctionSpec('fg.uminus');

    expect(subtract?.glyph).toBe('\u2212');
    expect(subtractOp?.glyph).toBe('\u2212');
    expect(subtractOp?.glyphPlaintext).toBe('-');
    expect(uminus?.glyph).toBe('\u2212');
  });
});

describe('reproduceSheetBranches and branch exports', () => {
  const numSymbol = (id: string, value: number): SheetSymbol => ({
    id,
    glyph: id,
    description: id,
    valueTree: {
      rootKey: 'r',
      result: { kind: 'number', value },
      nodes: [{ kind: 'literal', key: 'r', value: { kind: 'number', value } }],
    },
  });

  const emptySymbol = (id: string): SheetSymbol => ({
    id,
    glyph: id,
    description: id,
    valueTree: {
      rootKey: 'r',
      result: { kind: 'empty' },
      nodes: [{ kind: 'literal', key: 'r', value: { kind: 'empty' } }],
    },
  });

  const conditionalNodes: SheetValueNode[] = [
    { kind: 'symbol', key: 'x', symbolId: 'x' },
    { kind: 'literal', key: 'zero', value: { kind: 'number', value: 0 } },
    { kind: 'function', key: 'cmp', functionId: 'fg.gt', argKeys: ['x', 'zero'] },
    { kind: 'symbol', key: 'hi', symbolId: 'hi' },
    { kind: 'symbol', key: 'lo', symbolId: 'lo' },
    {
      kind: 'function',
      key: 'root',
      functionId: 'fg.cnd',
      argKeys: ['cmp', 'hi', 'lo'],
    },
  ];

  it('reproduces active branches, short-circuits untaken empty symbols, and returns dependencies', () => {
    const symbols = [numSymbol('x', 5), numSymbol('hi', 10), emptySymbol('lo')];
    expect(reproduceSheetBranches(conditionalNodes, 'root', symbols)).toEqual([
      {
        nodeKey: 'root',
        value: true,
        selectedKey: 'hi',
        usedKeys: ['cmp', 'hi', 'root', 'x', 'zero'],
      },
    ]);
    const deps = collectSheetSymbolDependencies(
      conditionalNodes,
      'root',
      symbols,
    );
    expect(new Set(deps.referenced)).toEqual(new Set(['x', 'hi', 'lo']));
    expect(new Set(deps.used)).toEqual(new Set(['x', 'hi']));

    expect(
      reproduceSheetBranches(conditionalNodes, 'root', [
        emptySymbol('x'),
        numSymbol('hi', 10),
        numSymbol('lo', -10),
      ]),
    ).toBeUndefined();

    expect(
      reproduceSheetBranches(
        [
          { kind: 'literal', key: 'e', value: { kind: 'empty' } },
          { kind: 'literal', key: 'z', value: { kind: 'number', value: 0 } },
          { kind: 'function', key: 'c', functionId: 'fg.gt', argKeys: ['e', 'z'] },
          { kind: 'function', key: 'r', functionId: 'fg.cnd', argKeys: ['c', 'z', 'z'] },
        ],
        'r',
        [],
      ),
    ).toBeUndefined();

    expect(typeof reproduceBranches).toBe('function');
    expect(typeof usedSymbolIds).toBe('function');
    expect(typeof referencedSymbolIds).toBe('function');
  });
});

describe('optional choices across contracts and converter', () => {
  const baseCsoSymbol = {
    id: 'g',
    glyph: 'g',
    description: 'Grade',
    unit: '',
    valueTree: {
      rootKey: 'n1',
      result: { kind: 'number' as const, value: 235 },
      nodes: [
        {
          key: 'n1',
          mode: 'LITERAL' as const,
          literal: { kind: 'number' as const, value: 235 },
        },
      ],
    },
  };

  it('validates choices and bounds exclusion on authoring, CSO, and sheet symbols and forwards in to-sheet', () => {
    const choices: InputChoice[] = [
      { value: 235, label: 'S235' },
      { value: 355, label: 'S355' },
    ];
    expect(
      AuthoringEvidenceSchema.safeParse({
        version: '2',
        parameters: [
          {
            invocationId: 'root',
            parameterName: 'g',
            symbolId: 'g',
            numericType: 'int',
            unit: '',
            choices,
            location: span('m.cso.py', 1),
            origin: { kind: 'local' },
          },
        ],
        uses: [],
        outputDeclarations: [],
        outputs: [],
      }).success,
    ).toBe(true);

    expect(
      CalculationSourceSymbolSchema.safeParse({ ...baseCsoSymbol, choices })
        .success,
    ).toBe(true);
    expect(
      CalculationSourceSymbolSchema.safeParse({ ...baseCsoSymbol, choices: [] })
        .success,
    ).toBe(false);
    expect(
      customCodes(
        CalculationSourceSymbolSchema.safeParse({
          ...baseCsoSymbol,
          choices: [{ value: 1 }, { value: 1 }],
        }),
      ),
    ).toContain('DUPLICATE_INPUT_CHOICE');
    expect(
      customCodes(
        CalculationSourceSymbolSchema.safeParse({
          ...baseCsoSymbol,
          choices,
          bounds: { gt: 0 },
        }),
      ),
    ).toContain('INVALID_BOUNDS');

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
              { kind: 'symbol', symbol: { ...baseCsoSymbol, choices } },
              {
                kind: 'symbol',
                symbol: { ...baseCsoSymbol, id: 'u', glyph: 'u' },
              },
            ],
          },
        ],
      },
      { id: 'sheet', label: 'Sheet' },
    );
    expect(converted.sheet.symbols[0].choices).toEqual(choices);
    expect('choices' in converted.sheet.symbols[1]).toBe(false);

    expect(
      customCodes(
        SheetSymbolSchema.safeParse({
          ...converted.sheet.symbols[0],
          bounds: { gt: 0 },
        }),
      ),
    ).toContain('INVALID_BOUNDS');
  });

  it('validates local choice equality (including -0 and labels), type consistency, and bounds exclusion in ExecutionPayloadSchema', () => {
    const valid = ExecutionPayloadSchema.safeParse(
      makeRootExecution({
        value: -0,
        numericType: 'float',
        paramChoices: [{ value: -0, label: 'neg' }, { value: 1, label: 'one' }],
        symbolChoices: [{ value: -0, label: 'neg' }, { value: 1, label: 'one' }],
      }),
    );
    expect(valid.success).toBe(true);

    const negZeroMismatch = ExecutionPayloadSchema.safeParse(
      makeRootExecution({
        value: 0,
        numericType: 'float',
        paramChoices: [{ value: -0 }],
        symbolChoices: [{ value: 0 }],
      }),
    );
    expect(negZeroMismatch.success).toBe(false);
    expect(customCodes(negZeroMismatch)).toContain('INVALID_INPUT_CHOICES');

    const labelMismatch = ExecutionPayloadSchema.safeParse(
      makeRootExecution({
        paramChoices: [{ value: 2, label: 'A' }],
        symbolChoices: [{ value: 2, label: 'B' }],
      }),
    );
    expect(labelMismatch.success).toBe(false);
    expect(customCodes(labelMismatch)).toContain('INVALID_INPUT_CHOICES');

    const intFloatChoice = ExecutionPayloadSchema.safeParse(
      makeRootExecution({
        value: 2,
        numericType: 'int',
        paramChoices: [{ value: 2 }, { value: 2.5 }],
        symbolChoices: [{ value: 2 }, { value: 2.5 }],
      }),
    );
    expect(intFloatChoice.success).toBe(false);
    expect(customCodes(intFloatChoice)).toContain('NUMERIC_KIND_MISMATCH');

    const conflict = ExecutionPayloadSchema.safeParse(
      makeRootExecution({
        paramChoices: [{ value: 2 }],
        paramBounds: { gt: 0 },
        symbolChoices: [{ value: 2 }],
      }),
    );
    expect(conflict.success).toBe(false);
    expect(customCodes(conflict)).toContain('INVALID_BOUNDS');
  });
});

describe('PreparedDocumentSchema outputSymbolIds', () => {
  const hash = 'a'.repeat(64);
  const makeDoc = ({
    outputSymbolIds,
    keyOutputSymbolIds,
  }: {
    outputSymbolIds?: string[];
    keyOutputSymbolIds?: string[];
  } = {}) => ({
    documentVersion: '2' as const,
    title: 'Doc',
    source: { kind: 'legacy' as const, fixtureId: 'f', fixtureSha256: hash },
    context: [],
    rootSectionIds: ['root'],
    sections: [
      {
        id: 'root',
        title: 'Root',
        sourcePlacementId: 'sec-root',
        context: [],
        items: [
          {
            kind: 'symbol' as const,
            operands: [],
            symbol: {
              id: 'y',
              glyph: 'y',
              unit: '',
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
            context: [],
            sourcePlacementId: 'p-y',
          },
        ],
      },
    ],
    detachedSymbols: [],
    ...(outputSymbolIds !== undefined ? { outputSymbolIds } : {}),
    ...(keyOutputSymbolIds !== undefined ? { keyOutputSymbolIds } : {}),
    assets: [],
    historicalReviews: [],
  });

  it('accepts omitted or valid outputSymbolIds and keyOutputSymbolIds and rejects unresolved or empty IDs', () => {
    const omitted = PreparedDocumentSchema.safeParse(makeDoc());
    expect(omitted.success).toBe(true);
    if (omitted.success) {
      expect('keyOutputSymbolIds' in omitted.data).toBe(false);
    }
    expect(
      PreparedDocumentSchema.safeParse(makeDoc({ outputSymbolIds: ['y'] }))
        .success,
    ).toBe(true);
    expect(
      PreparedDocumentSchema.safeParse(makeDoc({ outputSymbolIds: [] }))
        .success,
    ).toBe(true);
    expect(
      PreparedDocumentSchema.safeParse(makeDoc({ outputSymbolIds: [''] }))
        .success,
    ).toBe(false);
    expect(
      customCodes(
        PreparedDocumentSchema.safeParse(
          makeDoc({ outputSymbolIds: ['missing'] }),
        ),
      ),
    ).toContain('UNRESOLVED_DOCUMENT_SYMBOL');

    expect(
      PreparedDocumentSchema.safeParse(makeDoc({ keyOutputSymbolIds: ['y'] }))
        .success,
    ).toBe(true);
    expect(
      PreparedDocumentSchema.safeParse(makeDoc({ keyOutputSymbolIds: [] }))
        .success,
    ).toBe(true);
    expect(
      PreparedDocumentSchema.safeParse(makeDoc({ keyOutputSymbolIds: [''] }))
        .success,
    ).toBe(false);
    expect(
      customCodes(
        PreparedDocumentSchema.safeParse(
          makeDoc({ keyOutputSymbolIds: ['missing'] }),
        ),
      ),
    ).toContain('UNRESOLVED_DOCUMENT_SYMBOL');
  });
});

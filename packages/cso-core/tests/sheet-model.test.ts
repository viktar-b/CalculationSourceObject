import {
  createSheetFromCalculationSourceJson,
  createSheetFromValueTreeJson,
  getFunctionBinaryOperatorById,
  getRootSectionItems,
  safeParseValueTreeJson,
  type SheetDocument,
  SheetDocumentSchema,
  SheetOperatorPriority,
  SheetSymbolSchema,
  SheetValueTreeSchema,
} from '@cs-object/core';
import { describe, expect, test } from 'vitest';

const minimalSheet = {
  id: 'minimal-sheet',
  title: 'Minimal sheet',
  rootSectionId: 'root',
  sections: [
    {
      id: 'root',
      title: 'Calculations',
      items: [{ kind: 'symbol', id: 'a' }],
    },
  ],
  symbols: [
    {
      id: 'a',
      glyph: 'a',
      description: 'Input value',
      unit: 'mm',
      comment: '',
      valueTree: {
        rootKey: 'a-value',
        result: { kind: 'number', value: 12 },
        nodes: [
          {
            kind: 'literal',
            key: 'a-value',
            value: { kind: 'number', value: 12 },
            draft: '12',
          },
        ],
      },
    },
  ],
} satisfies SheetDocument;

describe('SheetDocumentSchema', () => {
  test('validates the minimal render contract', () => {
    const parsed: SheetDocument = SheetDocumentSchema.parse(minimalSheet);

    expect(parsed.id).toBe('minimal-sheet');
    expect(parsed.sections[0]?.items).toEqual([{ kind: 'symbol', id: 'a' }]);
    expect(parsed.symbols[0]?.valueTree.result).toEqual({
      kind: 'number',
      value: 12,
    });
  });

  test('rejects backend and GraphQL-shaped fields', () => {
    const result = SheetDocumentSchema.safeParse({
      ...minimalSheet,
      __typename: 'BackendWorkspace',
      owner: { id: 'owner' },
      acl: null,
      visibility: 'VISIBLE',
    });

    expect(result.success).toBe(false);
  });

  test('rejects value tree nodes with stale workspace metadata', () => {
    const result = SheetDocumentSchema.safeParse({
      ...minimalSheet,
      symbols: [
        {
          ...minimalSheet.symbols[0],
          valueTree: {
            ...minimalSheet.symbols[0].valueTree,
            nodes: [
              {
                ...minimalSheet.symbols[0].valueTree.nodes[0],
                __typename: 'BackendValueTreeNode',
                mode: 'LITERAL',
                auxMeta: { items: [] },
              },
            ],
          },
        },
      ],
    });

    expect(result.success).toBe(false);
  });

  test('accepts function ids used by source fixtures', () => {
    const functionIds = [
      'fg.or',
      'fg.and',
      'fg.stub',
      'fg.ceil',
      'fg.round',
      'fg.deg',
    ];
    const result = SheetDocumentSchema.safeParse({
      ...minimalSheet,
      symbols: functionIds.map((functionId) => ({
        id: functionId.replace('.', '-'),
        glyph: functionId,
        description: functionId,
        unit: '',
        comment: '',
        valueTree: {
          rootKey: 'root',
          result: { kind: 'empty' },
          nodes: [
            {
              kind: 'function',
              key: 'root',
              functionId,
              argKeys: [],
            },
          ],
        },
      })),
      sections: [
        {
          id: 'root',
          title: 'Calculations',
          items: functionIds.map((functionId) => ({
            kind: 'symbol',
            id: functionId.replace('.', '-'),
          })),
        },
      ],
    });

    expect(result.success).toBe(true);
  });

  test('rejects cyclic value trees while accepting shared in-degree-2 DAG operands', () => {
    const cyclicTree = {
      rootKey: 'k',
      result: { kind: 'empty' as const },
      nodes: [
        {
          kind: 'function' as const,
          key: 'k',
          functionId: 'fg.add',
          argKeys: ['a', 'k'],
        },
        { kind: 'literal' as const, key: 'a', value: { kind: 'number' as const, value: 1 } },
      ],
    };
    const treeResult = SheetValueTreeSchema.safeParse(cyclicTree);
    expect(treeResult.success).toBe(false);
    if (!treeResult.success) {
      expect(treeResult.error.issues[0]?.path).toEqual([
        'nodes',
        0,
        'argKeys',
        1,
      ]);
    }
    expect(
      SheetDocumentSchema.safeParse({
        ...minimalSheet,
        symbols: [{ ...minimalSheet.symbols[0], valueTree: cyclicTree }],
      }).success,
    ).toBe(false);

    const chainedDag = {
      rootKey: 'and',
      result: { kind: 'boolean' as const, value: true },
      nodes: [
        { kind: 'literal' as const, key: 'zero', value: { kind: 'number' as const, value: 0 } },
        { kind: 'symbol' as const, key: 'x', symbolId: 'a' },
        { kind: 'literal' as const, key: 'ten', value: { kind: 'number' as const, value: 10 } },
        { kind: 'function' as const, key: 'lt1', functionId: 'fg.lt', argKeys: ['zero', 'x'] },
        { kind: 'function' as const, key: 'lt2', functionId: 'fg.lt', argKeys: ['x', 'ten'] },
        { kind: 'function' as const, key: 'and', functionId: 'fg.and', argKeys: ['lt1', 'lt2'] },
      ],
    };
    expect(SheetValueTreeSchema.safeParse(chainedDag).success).toBe(true);

    const cyclicJson = safeParseValueTreeJson({
      sections: [
        {
          symbols: [
            {
              id: 'x',
              valueTree: [
                { key: 'k', function: 'fg.add', arguments: ['a', 'k'] },
                { key: 'a', literal: 1 },
              ],
            },
          ],
        },
      ],
    });
    expect(cyclicJson.success).toBe(false);

    const dagJson = safeParseValueTreeJson({
      sections: [
        {
          symbols: [
            {
              id: 'x',
              valueTree: [
                { key: 'and', function: 'fg.and', arguments: ['lt1', 'lt2'] },
                { key: 'lt1', function: 'fg.lt', arguments: ['zero', 'mid'] },
                { key: 'lt2', function: 'fg.lt', arguments: ['mid', 'ten'] },
                { key: 'zero', literal: 0 },
                { key: 'mid', literal: 5 },
                { key: 'ten', literal: 10 },
              ],
            },
          ],
        },
      ],
    });
    expect(dagJson.success).toBe(true);
  });
});

describe('synthetic root section ID disambiguation', () => {
  test('keeps unused default root section IDs unchanged', () => {
    const vt = createSheetFromValueTreeJson(
      {
        sections: [
          {
            id: 'inputs',
            symbols: [{ id: 'x', valueTree: [{ key: 'k', literal: 1 }] }],
          },
        ],
      },
      { id: 'foo', label: 'Foo' },
    );
    expect(vt.sheet.id).toBe('foo-sheet');
    expect(vt.sheet.rootSectionId).toBe('foo-sheet');

    const cso = createSheetFromCalculationSourceJson(
      {
        schemaVersion: '1.0.0',
        title: 'T',
        source: { id: 'src', metadata: {} },
        rootSectionIds: ['s1', 's2'],
        sections: [
          { id: 's1', title: 'S1', items: [] },
          { id: 's2', title: 'S2', items: [] },
        ],
      },
      { id: 'src', label: 'Src' },
    );
    expect(cso.sheet.rootSectionId).toBe('src-root-section');
  });

  test('disambiguates colliding value-tree-json root section IDs without self-reference', () => {
    const { sheet } = createSheetFromValueTreeJson(
      {
        sections: [
          {
            id: ' foo-sheet ',
            symbols: [{ id: 'x', valueTree: [{ key: 'kx', literal: 1 }] }],
          },
          {
            id: 'foo-sheet-2',
            symbols: [{ id: 'y', valueTree: [{ key: 'ky', literal: 2 }] }],
          },
        ],
      },
      { id: 'foo', label: 'Foo' },
    );
    expect(sheet.id).toBe('foo-sheet');
    expect(sheet.rootSectionId).toBe('foo-sheet-3');
    expect(getRootSectionItems(sheet).map((item) => item.kind)).toEqual([
      'section',
      'symbol',
      'section',
      'symbol',
    ]);

    const explicit = createSheetFromValueTreeJson(
      {
        sections: [
          {
            id: 'custom',
            symbols: [{ id: 'x', valueTree: [{ key: 'kx', literal: 1 }] }],
          },
        ],
      },
      { id: 'foo', label: 'Foo', sheetId: 'custom' },
    );
    expect(explicit.sheet.id).toBe('custom');
    expect(explicit.sheet.rootSectionId).toBe('custom-2');
    expect(getRootSectionItems(explicit.sheet)).toHaveLength(2);
  });

  test('disambiguates colliding calculation-source synthetic root section IDs including nested sections', () => {
    const { sheet } = createSheetFromCalculationSourceJson(
      {
        schemaVersion: '1.0.0',
        title: 'T',
        source: { id: 'src', metadata: {} },
        rootSectionIds: ['src-root-section', 's2'],
        sections: [
          {
            id: 'src-root-section',
            title: 'S1',
            items: [{ kind: 'section', id: 'src-root-section-2' }],
          },
          { id: 'src-root-section-2', title: 'Nested', items: [] },
          { id: 's2', title: 'S2', items: [] },
        ],
      },
      { id: 'src', label: 'Src' },
    );
    expect(sheet.rootSectionId).toBe('src-root-section-3');
    expect(
      getRootSectionItems(sheet).map((item) =>
        item.kind === 'section' ? item.section.id : item.symbol.id,
      ),
    ).toEqual(['src-root-section', 'src-root-section-2', 's2']);
  });

  test('rejects duplicate ids, varnames, and cross-symbol collisions in value-tree JSON while allowing same-symbol id === varname', () => {
    expect(
      safeParseValueTreeJson({
        sections: [
          {
            id: 's1',
            symbols: [
              { id: 'x', varname: 'x', valueTree: [{ key: 'k', literal: 1 }] },
            ],
          },
        ],
      }).success,
    ).toBe(true);

    for (const invalid of [
      {
        sections: [
          {
            symbols: [
              { id: 'x', valueTree: [{ key: 'k', literal: 10 }] },
              { id: 'y', varname: 'x', valueTree: [{ key: 'k', literal: 20 }] },
            ],
          },
        ],
      },
      {
        sections: [
          {
            symbols: [
              { id: 'dup', valueTree: [{ key: 'k', literal: 1 }] },
              { id: 'dup', valueTree: [{ key: 'k', literal: 2 }] },
            ],
          },
        ],
      },
      {
        sections: [
          {
            symbols: [
              { varname: 'dup', valueTree: [{ key: 'k', literal: 1 }] },
              { varname: 'dup', valueTree: [{ key: 'k', literal: 2 }] },
            ],
          },
        ],
      },
      {
        sections: [
          { id: 'sec', symbols: [{ valueTree: [{ key: 'k', literal: 1 }] }] },
          { id: 'sec', symbols: [{ valueTree: [{ key: 'k', literal: 2 }] }] },
        ],
      },
    ]) {
      expect(safeParseValueTreeJson(invalid).success).toBe(false);
    }

    expect(() =>
      createSheetFromValueTreeJson(
        {
          sections: [
            {
              symbols: [
                { valueTree: [{ key: 'k', literal: 1 }] },
                { id: 'd-symbol-0-0', valueTree: [{ key: 'k', literal: 2 }] },
              ],
            },
          ],
        },
        { id: 'd', label: 'D' },
      ),
    ).toThrow(/Duplicate symbol id/);
  });

  test('rejects duplicate ids, section cycles, nested root, and diamond section DAGs in SheetDocumentSchema and getRootSectionItems', () => {
    const sym = (id: string) => ({
      id,
      glyph: id,
      description: id,
      unit: '',
      valueTree: {
        rootKey: 'r',
        result: { kind: 'number' as const, value: 1 },
        nodes: [
          { kind: 'literal' as const, key: 'r', value: { kind: 'number' as const, value: 1 } },
        ],
      },
    });
    expect(
      SheetDocumentSchema.safeParse({
        id: 's',
        title: 'T',
        rootSectionId: 'a',
        sections: [
          { id: 'a', title: '1', items: [] },
          { id: 'a', title: '2', items: [] },
        ],
        symbols: [],
      }).success,
    ).toBe(false);
    expect(
      SheetDocumentSchema.safeParse({
        id: 's',
        title: 'T',
        rootSectionId: 'a',
        sections: [{ id: 'a', title: '1', items: [] }],
        symbols: [sym('x'), sym('x')],
      }).success,
    ).toBe(false);
    expect(
      SheetDocumentSchema.safeParse({
        id: 's',
        title: 'T',
        rootSectionId: 'a',
        sections: [{ id: 'a', title: '1', items: [{ kind: 'section', id: 'a' }] }],
        symbols: [],
      }).success,
    ).toBe(false);
    expect(
      SheetDocumentSchema.safeParse({
        id: 's',
        title: 'T',
        rootSectionId: 'r',
        sections: [
          { id: 'r', title: 'R', items: [] },
          { id: 'a', title: 'A', items: [{ kind: 'section', id: 'b' }] },
          { id: 'b', title: 'B', items: [{ kind: 'section', id: 'a' }] },
        ],
        symbols: [],
      }).success,
    ).toBe(false);
    expect(
      SheetDocumentSchema.safeParse({
        id: 's',
        title: 'T',
        rootSectionId: 'r',
        sections: [
          { id: 'r', title: 'R', items: [] },
          { id: 'u', title: 'U', items: [{ kind: 'section', id: 'r' }] },
        ],
        symbols: [],
      }).success,
    ).toBe(false);

    const dag: SheetDocument = {
      id: 's',
      title: 'T',
      rootSectionId: 's0',
      sections: Array.from({ length: 24 }, (_, i) => ({
        id: `s${i}`,
        title: `S${i}`,
        items:
          i + 1 < 24
            ? [
                { kind: 'section', id: `s${i + 1}` },
                { kind: 'section', id: `s${i + 1}` },
              ]
            : [],
      })),
      symbols: [],
    };
    expect(SheetDocumentSchema.safeParse(dag).success).toBe(false);
    const started = performance.now();
    expect(() => getRootSectionItems(dag)).toThrow(/referenced more than once/);
    expect(performance.now() - started).toBeLessThan(500);
  });

  test('orders Compare operators tighter than Equality and validates symbol units and constraints', () => {
    expect(SheetOperatorPriority.LogicalOr).toBeLessThan(
      SheetOperatorPriority.LogicalAnd,
    );
    expect(SheetOperatorPriority.LogicalAnd).toBeLessThan(
      SheetOperatorPriority.Equality,
    );
    expect(SheetOperatorPriority.Equality).toBeLessThan(
      SheetOperatorPriority.Compare,
    );
    expect(SheetOperatorPriority.Compare).toBeLessThan(
      SheetOperatorPriority.AddSubtract,
    );
    expect(SheetOperatorPriority.AddSubtract).toBeLessThan(
      SheetOperatorPriority.MultiplyDivide,
    );
    expect(SheetOperatorPriority.MultiplyDivide).toBeLessThan(
      SheetOperatorPriority.Exponentiation,
    );
    for (const compareId of ['fg.lt', 'fg.le', 'fg.gt', 'fg.ge']) {
      for (const eqId of ['fg.eq', 'fg.ne']) {
        expect(
          getFunctionBinaryOperatorById(compareId)?.priority,
        ).toBeGreaterThan(
          getFunctionBinaryOperatorById(eqId)?.priority ?? Number.POSITIVE_INFINITY,
        );
      }
    }

    const baseSymbol = minimalSheet.symbols[0];
    expect(
      SheetSymbolSchema.safeParse({ ...baseSymbol, unit: 'm^(' }).success,
    ).toBe(false);
    expect(
      SheetSymbolSchema.safeParse({
        ...baseSymbol,
        choices: [{ value: 1 }, { value: 2 }],
        bounds: { gt: 0 },
      }).success,
    ).toBe(false);
  });
});

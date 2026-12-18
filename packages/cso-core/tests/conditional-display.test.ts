import { describe, expect, it } from 'vitest';
import {
  CalculationSourceSymbolSchema,
  ConditionalDisplaySchema,
  SheetSymbolSchema,
  createSheetFromCalculationSourceObject,
} from '../src/index.ts';

const sourceCndTree = {
  rootKey: 'n1',
  result: { kind: 'number' as const, value: 1 },
  nodes: [
    {
      key: 'n1',
      mode: 'FUNCTION' as const,
      funcSpec: { id: 'fg.cnd' },
      funcArgs: [{ key: 'n2' }, { key: 'n3' }, { key: 'n4' }],
    },
    {
      key: 'n2',
      mode: 'LITERAL' as const,
      literal: { kind: 'boolean' as const, value: true },
    },
    {
      key: 'n3',
      mode: 'LITERAL' as const,
      literal: { kind: 'number' as const, value: 1 },
    },
    {
      key: 'n4',
      mode: 'LITERAL' as const,
      literal: { kind: 'number' as const, value: 2 },
    },
  ],
};

const sourceAddTree = {
  rootKey: 'n1',
  result: { kind: 'number' as const, value: 3 },
  nodes: [
    {
      key: 'n1',
      mode: 'FUNCTION' as const,
      funcSpec: { id: 'fg.add' },
      funcArgs: [{ key: 'n2' }, { key: 'n3' }],
    },
    {
      key: 'n2',
      mode: 'LITERAL' as const,
      literal: { kind: 'number' as const, value: 1 },
    },
    {
      key: 'n3',
      mode: 'LITERAL' as const,
      literal: { kind: 'number' as const, value: 2 },
    },
  ],
};

const sourceLiteralTree = {
  rootKey: 'n1',
  result: { kind: 'number' as const, value: 1 },
  nodes: [
    {
      key: 'n1',
      mode: 'LITERAL' as const,
      literal: { kind: 'number' as const, value: 1 },
    },
  ],
};

const sheetCndTree = {
  rootKey: 'n1',
  result: { kind: 'number' as const, value: 1 },
  nodes: [
    {
      key: 'n1',
      kind: 'function' as const,
      functionId: 'fg.cnd',
      argKeys: ['n2', 'n3', 'n4'],
    },
    {
      key: 'n2',
      kind: 'literal' as const,
      value: { kind: 'boolean' as const, value: true },
    },
    {
      key: 'n3',
      kind: 'literal' as const,
      value: { kind: 'number' as const, value: 1 },
    },
    {
      key: 'n4',
      kind: 'literal' as const,
      value: { kind: 'number' as const, value: 2 },
    },
  ],
};

const sheetAddTree = {
  rootKey: 'n1',
  result: { kind: 'number' as const, value: 3 },
  nodes: [
    {
      key: 'n1',
      kind: 'function' as const,
      functionId: 'fg.add',
      argKeys: ['n2', 'n3'],
    },
    {
      key: 'n2',
      kind: 'literal' as const,
      value: { kind: 'number' as const, value: 1 },
    },
    {
      key: 'n3',
      kind: 'literal' as const,
      value: { kind: 'number' as const, value: 2 },
    },
  ],
};

const sheetLiteralTree = {
  rootKey: 'n1',
  result: { kind: 'number' as const, value: 1 },
  nodes: [
    {
      key: 'n1',
      kind: 'literal' as const,
      value: { kind: 'number' as const, value: 1 },
    },
  ],
};

describe('ConditionalDisplaySchema and symbol validation', () => {
  it('accepts brace and table and rejects unknown values', () => {
    expect(ConditionalDisplaySchema.safeParse('brace').success).toBe(true);
    expect(ConditionalDisplaySchema.safeParse('table').success).toBe(true);
    expect(ConditionalDisplaySchema.safeParse('taken-only').success).toBe(
      false,
    );
    expect(ConditionalDisplaySchema.safeParse('grid').success).toBe(false);
    expect(ConditionalDisplaySchema.safeParse(1).success).toBe(false);
  });

  it('validates conditional on CalculationSourceSymbolSchema', () => {
    const base = { id: 'k', glyph: 'k_a', valueTree: sourceCndTree };
    expect(CalculationSourceSymbolSchema.safeParse(base).success).toBe(true);
    expect(
      CalculationSourceSymbolSchema.safeParse({
        ...base,
        conditional: 'brace',
      }).success,
    ).toBe(true);
    expect(
      CalculationSourceSymbolSchema.safeParse({
        ...base,
        conditional: 'table',
      }).success,
    ).toBe(true);
    expect(
      CalculationSourceSymbolSchema.safeParse({
        ...base,
        conditional: 'grid',
      }).success,
    ).toBe(false);

    for (const valueTree of [sourceLiteralTree, sourceAddTree]) {
      const rejected = CalculationSourceSymbolSchema.safeParse({
        id: 'k',
        glyph: 'k_a',
        conditional: 'table',
        valueTree,
      });
      expect(rejected.success).toBe(false);
      if (!rejected.success) {
        expect(rejected.error.issues[0]?.path).toEqual(['conditional']);
        expect(
          rejected.error.issues[0]?.code === 'custom' &&
            rejected.error.issues[0].params?.diagnosticCode,
        ).toBe('INVALID_METADATA');
      }
      expect(
        CalculationSourceSymbolSchema.safeParse({
          id: 'k',
          glyph: 'k_a',
          conditional: 'brace',
          valueTree,
        }).success,
      ).toBe(true);
    }
  });

  it('validates conditional on SheetSymbolSchema', () => {
    const base = {
      id: 'k',
      glyph: 'k_a',
      description: 'Factor',
      valueTree: sheetCndTree,
    };
    expect(SheetSymbolSchema.safeParse(base).success).toBe(true);
    expect(
      SheetSymbolSchema.safeParse({ ...base, conditional: 'brace' }).success,
    ).toBe(true);
    expect(
      SheetSymbolSchema.safeParse({ ...base, conditional: 'table' }).success,
    ).toBe(true);
    expect(
      SheetSymbolSchema.safeParse({ ...base, conditional: 'grid' }).success,
    ).toBe(false);

    for (const valueTree of [sheetLiteralTree, sheetAddTree]) {
      const rejected = SheetSymbolSchema.safeParse({
        id: 'k',
        glyph: 'k_a',
        description: 'Factor',
        conditional: 'table',
        valueTree,
      });
      expect(rejected.success).toBe(false);
      if (!rejected.success) {
        expect(rejected.error.issues[0]?.path).toEqual(['conditional']);
        expect(
          rejected.error.issues[0]?.code === 'custom' &&
            rejected.error.issues[0].params?.diagnosticCode,
        ).toBe('INVALID_METADATA');
      }
    }
  });

  it('forwards conditional in createSheetFromCalculationSourceObject', () => {
    const converted = createSheetFromCalculationSourceObject(
      {
        schemaVersion: '1.0.0',
        title: 'Doc',
        source: { id: 's', metadata: {} },
        rootSectionIds: ['sec'],
        sections: [
          {
            id: 'sec',
            title: 'Sec',
            items: [
              {
                kind: 'symbol',
                symbol: {
                  id: 'a',
                  glyph: 'k_1',
                  conditional: 'table',
                  valueTree: sourceCndTree,
                },
              },
              {
                kind: 'symbol',
                symbol: {
                  id: 'b',
                  glyph: 'k_2',
                  valueTree: sourceCndTree,
                },
              },
            ],
          },
        ],
      },
      { id: 'sheet', label: 'Sheet' },
    );
    const a = converted.sheet.symbols.find((sym) => sym.id === 'a');
    const b = converted.sheet.symbols.find((sym) => sym.id === 'b');
    expect(a?.conditional).toBe('table');
    expect(b && 'conditional' in b).toBe(false);
  });
});

import { describe, expect, test } from 'vitest';
import {
  formatValueTreePlaintext,
  sheetFunctionSpecs,
  type CalculationSourceValueTree,
} from '../src/index.ts';

const numNode = (
  key: string,
  value: number,
  numericKind: 'int' | 'float' = 'float',
  draft?: string,
) => ({
  key,
  mode: 'LITERAL' as const,
  ...(draft === undefined ? {} : { draft }),
  literal: { kind: 'number' as const, value, numericKind },
});

const symNode = (key: string, id: string) => ({
  key,
  mode: 'SYMBOL' as const,
  symbol: { id },
});

const fnNode = (key: string, id: string, argKeys: string[]) => ({
  key,
  mode: 'FUNCTION' as const,
  funcSpec: { id },
  funcArgs: argKeys.map((argKey) => ({ key: argKey })),
});

describe('formatValueTreePlaintext', () => {
  test('formats every function registered in sheetFunctionSpecs without an ad-hoc switch', () => {
    const sampleArgsById: Record<string, string[]> = {
      'fg.pi': [],
      'fg.noop': ['a'],
      'fg.stub': ['a'],
      'fg.uminus': ['a'],
      'fg.not': ['cmp'],
      'fg.xor': ['cmp', 'cmp2'],
      'fg.cnd': ['cmp', 'a', 'b'],
      'fg.and': ['cmp', 'cmp2'],
      'fg.or': ['cmp', 'cmp2'],
      'fg.atan2': ['a', 'b'],
      'fg.max': ['a', 'b'],
      'fg.min': ['a', 'b'],
      'fg.hypot': ['a', 'b'],
    };

    for (const spec of sheetFunctionSpecs) {
      const argKeys =
        sampleArgsById[spec.id] ?? ('operator' in spec ? ['a', 'b'] : ['a']);
      const tree: CalculationSourceValueTree = {
        rootKey: 'root',
        nodes: [
          fnNode('root', spec.id, argKeys),
          symNode('a', 'sym-a'),
          symNode('b', 'sym-b'),
          fnNode('cmp', 'fg.gt', ['a', 'zero']),
          fnNode('cmp2', 'fg.lt', ['b', 'ten']),
          numNode('zero', 0, 'int', '0'),
          numNode('ten', 10, 'int', '10'),
        ],
      };

      const symbolic = formatValueTreePlaintext(tree, {
        mode: 'symbolic',
        resolveSymbol: (id) => (id === 'sym-a' ? 'x' : 'y'),
      });
      expect(symbolic, spec.id).toBeTruthy();
      expect(symbolic, spec.id).not.toContain('fg.');
    }
  });

  test('respects operator precedence, associativity, and negative operand grouping', () => {
    // (a + b) * (c - (d - e))
    const arithmetic: CalculationSourceValueTree = {
      rootKey: 'mul',
      nodes: [
        fnNode('mul', 'fg.multiply', ['add', 'subOuter']),
        fnNode('add', 'fg.add', ['a', 'b']),
        fnNode('subOuter', 'fg.subtract', ['c', 'subInner']),
        fnNode('subInner', 'fg.subtract', ['d', 'e']),
        symNode('a', 'a'),
        symNode('b', 'b'),
        symNode('c', 'c'),
        symNode('d', 'd'),
        symNode('e', 'e'),
      ],
    };
    expect(
      formatValueTreePlaintext(arithmetic, {
        mode: 'symbolic',
        resolveSymbol: (id) => id,
      }),
    ).toBe('(a + b) * (c - (d - e))');

    // (-2) ** 2 and (a ** b) ** c vs a ** b ** c
    const negPow: CalculationSourceValueTree = {
      rootKey: 'pow',
      nodes: [
        fnNode('pow', 'fg.pow', ['neg', 'two']),
        numNode('neg', -2, 'int', '-2'),
        numNode('two', 2, 'int', '2'),
      ],
    };
    expect(
      formatValueTreePlaintext(negPow, {
        mode: 'symbolic',
        resolveSymbol: (id) => id,
      }),
    ).toBe('(-2) ** 2');

    // Substituted negative symbol on left of ** and right of -
    const subNeg: CalculationSourceValueTree = {
      rootKey: 'sub',
      nodes: [
        fnNode('sub', 'fg.subtract', ['pow', 'x']),
        fnNode('pow', 'fg.pow', ['x', 'two']),
        symNode('x', 'x'),
        numNode('two', 2, 'int', '2'),
      ],
    };
    expect(
      formatValueTreePlaintext(subNeg, {
        mode: 'substituted',
        resolveSymbol: () => '-3.5',
      }),
    ).toBe('(-3.5) ** 2 - (-3.5)');
  });

  test('evaluates only the active fg.cnd branch in substituted mode without touching dead branches', () => {
    // 1 / dead_sym if x > 0 else 2 * y
    const tree: CalculationSourceValueTree = {
      rootKey: 'cnd',
      nodes: [
        fnNode('cnd', 'fg.cnd', ['cond', 'thenArm', 'elseArm']),
        fnNode('cond', 'fg.gt', ['x', 'zero']),
        fnNode('thenArm', 'fg.divide', ['one', 'dead']),
        fnNode('elseArm', 'fg.multiply', ['two', 'y']),
        symNode('x', 'x'),
        symNode('dead', 'dead_sym'),
        symNode('y', 'y'),
        numNode('zero', 0, 'int', '0'),
        numNode('one', 1, 'int', '1'),
        numNode('two', 2, 'int', '2'),
      ],
    };

    const symbolic = formatValueTreePlaintext(tree, {
      mode: 'symbolic',
      resolveSymbol: (id) => id,
    });
    expect(symbolic).toBe('1 / dead_sym if x > 0 else 2 * y');

    const resolvedIds: string[] = [];
    const substituted = formatValueTreePlaintext(tree, {
      mode: 'substituted',
      resolveSymbol: (id) => {
        resolvedIds.push(id);
        if (id === 'dead_sym') {
          throw new Error('Must not resolve symbols in inactive branch');
        }
        return id === 'y' ? '7' : '0';
      },
      branchMap: new Map([['cnd', false]]),
    });

    expect(substituted).toBe('2 * 7');
    expect(resolvedIds).toEqual(['y']);
  });

  test('rejects unknown function IDs and exponential DAG blowups', () => {
    const unknownTree: CalculationSourceValueTree = {
      rootKey: 'r',
      nodes: [fnNode('r', 'fg.does_not_exist', ['a']), numNode('a', 1, 'int')],
    };
    expect(() =>
      formatValueTreePlaintext(unknownTree, {
        mode: 'symbolic',
        resolveSymbol: (id) => id,
      }),
    ).toThrow(/unsupported function/i);

    const depth = 20;
    const nodes: CalculationSourceValueTree['nodes'] = [
      numNode('n0', 1, 'int', '1'),
    ];
    for (let i = 1; i <= depth; i += 1) {
      nodes.push(fnNode(`n${i}`, 'fg.add', [`n${i - 1}`, `n${i - 1}`]));
    }
    expect(() =>
      formatValueTreePlaintext(
        { rootKey: `n${depth}`, nodes },
        { mode: 'symbolic', resolveSymbol: (id) => id },
      ),
    ).toThrow(/expansion limit/i);

    for (const invalidBudget of [Number.NaN, -1, Number.POSITIVE_INFINITY]) {
      expect(() =>
        formatValueTreePlaintext(
          { rootKey: 'n0', nodes: [numNode('n0', 1, 'int', '1')] },
          {
            mode: 'symbolic',
            resolveSymbol: (id) => id,
            maxExpansions: invalidBudget,
          },
        ),
      ).toThrow(/maxExpansions/i);
    }
  });
});

import {
  createSheetFromCalculationSourceJson,
  createSheetFromValueTreeJson,
  type SheetDocument,
  SheetDocumentSchema,
  type SheetValueNode,
} from '@cs-object/core';
import { FormulaSheet } from '@cs-object/react';
import React, { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, test } from 'vitest';
import { renderSpecialValueFunction } from '../src/mathml/function-renderers.tsx';
import { requiresExplicitOperandGroup } from '../src/mathml/symbol-value/operand-grouping.ts';
import { ValueTreeMathmlRenderer } from '../src/mathml/symbol-value/ValueTreeMathmlRenderer.tsx';

(
  globalThis as typeof globalThis & {
    React?: typeof React;
  }
).React = React;

const literalValue = {
  kind: 'number',
  value: 50,
} as const;

const sheet: SheetDocument = {
  id: 'render-test',
  title: 'Render test',
  rootSectionId: 'root',
  sections: [
    {
      id: 'root',
      title: 'Square',
      items: [
        { kind: 'section', id: 'square' },
        { kind: 'symbol', id: 'side-length' },
      ],
    },
    {
      id: 'square',
      title: 'Square',
      items: [],
    },
  ],
  symbols: [
    {
      id: 'side-length',
      glyph: 'a_t',
      description: 'Side length',
      unit: 'mm',
      valueTree: {
        rootKey: 'side-length-value',
        result: literalValue,
        nodes: [
          {
            kind: 'literal',
            key: 'side-length-value',
            value: literalValue,
          },
        ],
      },
    },
  ],
};

const htmlText = (html: string): string =>
  html
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const absoluteValueMarkup = (value: React.ReactNode): string => {
  const rendered = renderSpecialValueFunction({
    functionId: 'fg.abs',
    argReactNodes: [value],
  });
  if (!rendered) throw new Error('Expected an absolute-value renderer');
  return renderToStaticMarkup(rendered).replace(/ style="[^"]*"/g, '');
};

const namedFunctionMarkup = (
  functionId: string,
  values: readonly number[],
): string => {
  const valueTree: SheetDocument['symbols'][number]['valueTree'] = {
    rootKey: 'root',
    result: { kind: 'empty' },
    nodes: [
      {
        key: 'root',
        kind: 'function',
        functionId,
        argKeys: values.map((_, index) => `arg-${index}`),
      },
      ...values.map((value, index) => ({
        key: `arg-${index}`,
        kind: 'literal' as const,
        value: { kind: 'number' as const, value },
      })),
    ],
  };
  const functionSheet = SheetDocumentSchema.parse({
    ...sheet,
    symbols: [{ ...sheet.symbols[0], valueTree }],
  });
  return renderToStaticMarkup(
    createElement(ValueTreeMathmlRenderer, {
      sheet: functionSheet,
      valueTree: functionSheet.symbols[0].valueTree,
      viewOptions: {},
      noRootContainer: true,
    }),
  );
};

test.each([
  { parent: 'fg.and', nested: 'fg.or', arity: 2, fences: 1 },
  { parent: 'fg.and', nested: 'fg.or', arity: 3, fences: 1 },
  { parent: 'fg.or', nested: 'fg.and', arity: 2, fences: 1 },
  { parent: 'fg.and', nested: 'fg.and', arity: 2, fences: 1 },
])(
  'logical continuation lines preserve $parent / $nested grouping with $arity operands',
  ({ parent, nested, arity, fences }) => {
    const logicalSheet = SheetDocumentSchema.parse({
      ...sheet,
      symbols: [
        {
          ...sheet.symbols[0],
          valueTree: {
            rootKey: 'root',
            result: { kind: 'boolean', value: true },
            nodes: [
              {
                kind: 'function',
                key: 'root',
                functionId: parent,
                argKeys:
                  arity === 2
                    ? ['comparison-0', 'nested']
                    : ['comparison-0', 'nested', 'comparison-3'],
              },
              {
                kind: 'function',
                key: 'nested',
                functionId: nested,
                argKeys: ['comparison-1', 'comparison-2'],
              },
              ...[0, 1, 2, 3].map((index) => ({
                kind: 'function',
                key: `comparison-${index}`,
                functionId: 'fg.lt',
                argKeys: ['one', 'two'],
              })),
              {
                kind: 'literal',
                key: 'one',
                value: { kind: 'number', value: 1 },
              },
              {
                kind: 'literal',
                key: 'two',
                value: { kind: 'number', value: 2 },
              },
            ],
          },
        },
      ],
    });
    const symbol = logicalSheet.symbols[0];
    if (!symbol) throw new Error('Missing logical symbol');
    const markup = renderToStaticMarkup(
      createElement(ValueTreeMathmlRenderer, {
        sheet: logicalSheet,
        valueTree: symbol.valueTree,
        viewOptions: {},
        noRootContainer: true,
      }),
    );
    expect(htmlText(markup).replaceAll('&lt;', '<')).toBe(
      `1 < 2 ${parent === 'fg.and' ? 'and' : 'or'} ${fences ? '( ' : ''}1 < 2 ${nested === 'fg.and' ? 'and' : 'or'} 1 < 2${fences ? ' )' : ''}${arity === 3 ? ' and 1 < 2' : ''}`,
    );
    expect(
      markup.match(/<mo fence="true" stretchy="true">\(<\/mo>/g) ?? [],
    ).toHaveLength(fences);
    expect(markup.match(/data-logical-lines="true"/g)).toHaveLength(2);
  },
);

describe('FormulaSheet rendering', () => {
  test('renders item indexes inline with the description text', () => {
    const html = renderToStaticMarkup(createElement(FormulaSheet, { sheet }));
    const text = htmlText(html);

    expect(text).toContain('1. Square');
    expect(text).toContain('2. Side length');
    expect(html).toContain('data-formula-sheet-item-index="true"');
  });

  test('renders repeated symbol references as separate rows', () => {
    const repeatedSheet: SheetDocument = {
      ...sheet,
      sections: [
        {
          id: 'root',
          title: 'Square',
          items: [
            { kind: 'symbol', id: 'side-length' },
            { kind: 'symbol', id: 'side-length' },
          ],
        },
      ],
    };
    const html = renderToStaticMarkup(
      createElement(FormulaSheet, { sheet: repeatedSheet }),
    );
    const text = htmlText(html);

    expect(text).toContain('1. Side length');
    expect(text).toContain('2. Side length');
  });
});

test.each(['fg.pow', 'fg.uminus'])(
  'preserves a compound operand in %s MathML',
  (functionId) => {
    const compound = SheetDocumentSchema.parse({
      ...sheet,
      symbols: [
        {
          ...sheet.symbols[0],
          valueTree: {
            rootKey: 'root',
            result: { kind: 'number', value: functionId === 'fg.pow' ? 4 : -2 },
            nodes: [
              {
                key: 'root',
                kind: 'function',
                functionId,
                argKeys:
                  functionId === 'fg.pow'
                    ? ['difference', 'exponent']
                    : ['difference'],
              },
              {
                key: 'difference',
                kind: 'function',
                functionId: 'fg.subtract',
                argKeys: ['left', 'right'],
              },
              {
                key: 'left',
                kind: 'literal',
                value: { kind: 'number', value: 5 },
              },
              {
                key: 'right',
                kind: 'literal',
                value: { kind: 'number', value: 3 },
              },
              {
                key: 'exponent',
                kind: 'literal',
                value: { kind: 'number', value: 2 },
              },
            ],
          },
        },
      ],
    });
    const markup = renderToStaticMarkup(
      createElement(FormulaSheet, { sheet: compound }),
    );
    const formulas = (
      markup.match(/<math\b[^>]*>[\s\S]*?<\/math>/g) ?? []
    ).filter((math) => htmlText(math).includes('5'));
    expect(formulas.length).toBeGreaterThan(0);
    for (const formula of formulas) {
      expect(htmlText(formula)).toContain(
        functionId === 'fg.pow' ? '( 5 − 3 ) 2' : '− ( 5 − 3 )',
      );
      expect(formula.match(/<mo fence="true">\(<\/mo>/g)).toHaveLength(1);
      expect(formula.match(/<mo fence="true">\)<\/mo>/g)).toHaveLength(1);
    }
  },
);

test.each([
  { name: 'literal', value: -2, draft: undefined, expected: '( −2 ) 2' },
  { name: 'draft', value: 2, draft: '-2', expected: '( −2 ) 2' },
])('fences a negative $name power base', ({ value, draft, expected }) => {
  const negative = SheetDocumentSchema.parse({
    ...sheet,
    symbols: [
      {
        ...sheet.symbols[0],
        valueTree: {
          rootKey: 'root',
          result: { kind: 'number', value: 4 },
          nodes: [
            {
              key: 'root',
              kind: 'function',
              functionId: 'fg.pow',
              argKeys: ['base', 'exponent'],
            },
            {
              key: 'base',
              kind: 'literal',
              value: { kind: 'number', value },
              draft,
            },
            {
              key: 'exponent',
              kind: 'literal',
              value: { kind: 'number', value: 2 },
            },
          ],
        },
      },
    ],
  });
  expect(
    htmlText(
      renderToStaticMarkup(createElement(FormulaSheet, { sheet: negative })),
    ),
  ).toContain(expected);
});

describe.each([
  { functionId: 'fg.multiply', operator: '⋅' },
  { functionId: 'fg.subtract', operator: '−' },
  { functionId: 'fg.add', operator: '+' },
])('$functionId signed operands', ({ functionId, operator }) => {
  const cases: {
    name: string;
    right: SheetValueNode;
    left: number;
    referencedValue?: number;
    expected: string[];
    fences: number[];
  }[] = [
    {
      name: 'negative literal',
      right: {
        kind: 'literal',
        key: 'right',
        value: { kind: 'number', value: -2 },
      },
      left: 5,
      expected: [`5 ${operator} ( −2 )`],
      fences: [1],
    },
    {
      name: 'negative draft with positive backing',
      right: {
        kind: 'literal',
        key: 'right',
        value: { kind: 'number', value: 2 },
        draft: '  -2',
      },
      left: 5,
      expected: [`5 ${operator} ( −2 )`],
      fences: [1],
    },
    {
      name: 'negative substitution',
      right: { kind: 'symbol', key: 'right', symbolId: 'operand' },
      left: 5,
      referencedValue: -2,
      expected: [`5 ${operator} b`, `5 ${operator} ( −2 )`],
      fences: [0, 1],
    },
    {
      name: 'positive literal',
      right: {
        kind: 'literal',
        key: 'right',
        value: { kind: 'number', value: 2 },
      },
      left: 5,
      expected: [`5 ${operator} 2`],
      fences: [0],
    },
    {
      name: 'compound right operand',
      right: {
        kind: 'function',
        key: 'right',
        functionId: 'fg.subtract',
        argKeys: ['magnitude', 'one'],
      },
      left: 5,
      expected: [`5 ${operator} ( 2 − 1 )`],
      fences: [1],
    },
  ];

  test.each(cases)(
    '$name',
    ({ right, left, referencedValue, expected, fences }) => {
      const operandSheet = SheetDocumentSchema.parse({
        ...sheet,
        symbols: [
          {
            ...sheet.symbols[0],
            valueTree: {
              rootKey: 'root',
              result: { kind: 'number', value: 0 },
              nodes: [
                {
                  kind: 'function',
                  key: 'root',
                  functionId,
                  argKeys: ['left', 'right'],
                },
                {
                  kind: 'literal',
                  key: 'left',
                  value: { kind: 'number', value: left },
                },
                right,
                {
                  kind: 'literal',
                  key: 'magnitude',
                  value: { kind: 'number', value: 2 },
                },
                {
                  kind: 'literal',
                  key: 'one',
                  value: { kind: 'number', value: 1 },
                },
              ],
            },
          },
          ...(referencedValue === undefined
            ? []
            : [
                {
                  id: 'operand',
                  glyph: 'b',
                  description: 'Operand',
                  valueTree: {
                    rootKey: 'value',
                    result: { kind: 'number', value: referencedValue },
                    nodes: [
                      {
                        kind: 'literal',
                        key: 'value',
                        value: { kind: 'number', value: referencedValue },
                      },
                    ],
                  },
                },
              ]),
        ],
      });
      const markup = renderToStaticMarkup(
        createElement(FormulaSheet, { sheet: operandSheet }),
      );
      const formulas = (
        markup.match(/<math\b[^>]*>[\s\S]*?<\/math>/g) ?? []
      ).filter((math) => htmlText(math).includes('5'));

      expect(formulas.map(htmlText)).toEqual(
        expected.map((value) => `= ${value}`),
      );
      expect(
        formulas.map(
          (math) => (math.match(/<mo fence="true">\(<\/mo>/g) ?? []).length,
        ),
      ).toEqual(fences);
      expect(
        formulas.map(
          (math) => (math.match(/<mo fence="true">\)<\/mo>/g) ?? []).length,
        ),
      ).toEqual(fences);
    },
  );
});

test.each([
  { name: 'literal', value: -2, draft: undefined, expected: '+ ( −2 )' },
  { name: 'draft', value: 2, draft: '-2', expected: '+ ( −2 )' },
])(
  'groups negative $name continuation terms in long sums without fencing the first term',
  ({ value, draft, expected }) => {
    const terms: SheetValueNode[] = [
      { kind: 'literal', key: 'first', value: { kind: 'number', value: -5 } },
      {
        kind: 'literal',
        key: 'negative',
        value: { kind: 'number', value },
        draft,
      },
      { kind: 'symbol', key: 'reference', symbolId: 'operand' },
      {
        kind: 'function',
        key: 'unary',
        functionId: 'fg.uminus',
        argKeys: ['positive'],
      },
      { kind: 'literal', key: 'positive', value: { kind: 'number', value: 2 } },
      {
        kind: 'function',
        key: 'compound',
        functionId: 'fg.subtract',
        argKeys: ['positive', 'one'],
      },
    ];
    const sums: SheetValueNode[] = terms.slice(1).map((term, index) => ({
      kind: 'function',
      key: `sum${index + 1}`,
      functionId: 'fg.add',
      argKeys: [index === 0 ? 'first' : `sum${index}`, term.key],
    }));
    const longSum = SheetDocumentSchema.parse({
      ...sheet,
      symbols: [
        {
          ...sheet.symbols[0],
          glyph: 's',
          valueTree: {
            rootKey: 'sum5',
            result: { kind: 'number', value: -9 },
            nodes: [
              ...terms,
              ...sums,
              {
                kind: 'literal',
                key: 'one',
                value: { kind: 'number', value: 1 },
              },
            ],
          },
        },
        {
          id: 'operand',
          glyph: 'b',
          description: 'Operand',
          valueTree: {
            rootKey: 'value',
            result: { kind: 'number', value: -3 },
            nodes: [
              {
                kind: 'literal',
                key: 'value',
                value: { kind: 'number', value: -3 },
              },
            ],
          },
        },
      ],
    });
    const markup = renderToStaticMarkup(
      createElement(FormulaSheet, { sheet: longSum }),
    );
    const formulas = (markup.match(/<math\b[^>]*>[\s\S]*?<\/math>/g) ?? [])
      .map(htmlText)
      .filter((formula) => /[+=]/.test(formula));

    const lhs = markup.match(/<div class="cso-eq-lhs">[\s\S]*?<\/div>/g) ?? [];
    expect(lhs.map(htmlText)).toEqual(['s']);
    expect(formulas).toEqual([
      '= −5',
      expected,
      '+ b',
      '+ ( − 2 )',
      '+ 2',
      '+ ( 2 − 1 )',
      '= −5',
      expected,
      '+ ( −3 )',
      '+ ( − 2 )',
      '+ 2',
      '+ ( 2 − 1 )',
    ]);
  },
);

test('absolute-value bars enclose a compound argument', () => {
  const markup = absoluteValueMarkup(
    createElement(
      'mrow',
      null,
      createElement('mn', null, '5'),
      createElement('mo', null, '-'),
      createElement('mn', null, '3'),
    ),
  );

  expect(markup).toBe(
    '<mrow><mo fence="true" stretchy="true">|</mo><mrow><mn>5</mn><mo>-</mo><mn>3</mn></mrow><mo fence="true" stretchy="true">|</mo></mrow>',
  );
});

test.each([
  ['fg.hypot', [], 0],
  ['fg.hypot', [3], 0],
  ['fg.hypot', [2, 3, 6], 2],
  ['fg.atan2', [1, -1], 1],
] as const)(
  '%s renders arguments with complete fences',
  (id, values, separators) => {
    const markup = namedFunctionMarkup(id, values);

    expect(markup.match(/<mo fence="true">\(<\/mo>/g)).toHaveLength(1);
    expect(markup.match(/<mo fence="true">\)<\/mo>/g)).toHaveLength(1);
    expect(markup.match(/<mo separator="true">,<\/mo>/g) ?? []).toHaveLength(
      separators,
    );
    expect(htmlText(markup)).toContain(
      [
        id === 'fg.atan2' ? 'atan 2' : id.slice(3),
        '(',
        ...(values.length > 0
          ? [
              values
                .map((value) =>
                  value < 0 ? `−${Math.abs(value)}` : String(value),
                )
                .join(' , '),
            ]
          : []),
        ')',
      ].join(' '),
    );
  },
);

test.each(['fg.pi', 'fg.noop', 'fg.stub'])(
  '%s omits fences when empty',
  (id) => {
    const markup = namedFunctionMarkup(id, []);
    expect(markup).not.toContain('fence="true"');
  },
);

test.each(['fg.noop', 'fg.stub'])(
  '%s retains fences for nonempty content',
  (id) => {
    const markup = namedFunctionMarkup(id, [1]);
    expect(markup.match(/<mo fence="true">/g)).toHaveLength(2);
  },
);

test.each([false, true])(
  'groups nested NOT/XOR in symbolic and substituted MathML, numerical=%s',
  (numerical) => {
    const valueTree = {
      rootKey: 'root',
      result: { kind: 'number', value: 1 },
      nodes: [
        {
          key: 'root',
          kind: 'function',
          functionId: 'fg.not',
          argKeys: ['xor'],
        },
        {
          key: 'xor',
          kind: 'function',
          functionId: 'fg.xor',
          argKeys: ['left', 'right'],
        },
        {
          key: 'left',
          kind: 'function',
          functionId: 'fg.gt',
          argKeys: ['quantity', 'zero'],
        },
        {
          key: 'right',
          kind: 'function',
          functionId: 'fg.not',
          argKeys: ['less'],
        },
        {
          key: 'less',
          kind: 'function',
          functionId: 'fg.lt',
          argKeys: ['quantity', 'zero'],
        },
        { key: 'quantity', kind: 'symbol', symbolId: 'side-length' },
        { key: 'zero', kind: 'literal', value: { kind: 'number', value: 0 } },
      ],
    };
    const parsed = SheetDocumentSchema.parse({
      ...sheet,
      symbols: [
        ...sheet.symbols,
        { ...sheet.symbols[0], id: 'logic', glyph: 'q_{out}', valueTree },
      ],
    });
    const html = renderToStaticMarkup(
      createElement(ValueTreeMathmlRenderer, {
        sheet: parsed,
        valueTree: parsed.symbols[1].valueTree,
        viewOptions: { numerical },
        noRootContainer: true,
      }),
    );
    expect(htmlText(html)).toBe(
      numerical
        ? 'not ( ( 50 &gt; 0 ) xor ( not ( 50 &lt; 0 ) ) )'
        : 'not ( ( a t &gt; 0 ) xor ( not ( a t &lt; 0 ) ) )',
    );
    expect(html.match(/form="prefix"/g)).toHaveLength(2);
    expect(html).toContain(
      'form="infix" lspace="0.3em" rspace="0.3em">xor</mo>',
    );
    expect(html.match(/fence="true">\(/g)).toHaveLength(4);
  },
);

test.each(['fg.and', 'fg.or'])(
  'fences XOR as an operand of %s',
  (functionId) => {
    const parsed = SheetDocumentSchema.parse({
      ...sheet,
      symbols: [
        {
          ...sheet.symbols[0],
          valueTree: {
            rootKey: 'root',
            result: { kind: 'empty' },
            nodes: [
              {
                key: 'root',
                kind: 'function',
                functionId,
                argKeys: ['xor', 'third'],
              },
              {
                key: 'xor',
                kind: 'function',
                functionId: 'fg.xor',
                argKeys: ['first', 'second'],
              },
              {
                key: 'first',
                kind: 'literal',
                value: { kind: 'number', value: 1 },
              },
              {
                key: 'second',
                kind: 'literal',
                value: { kind: 'number', value: 2 },
              },
              {
                key: 'third',
                kind: 'literal',
                value: { kind: 'number', value: 3 },
              },
            ],
          },
        },
      ],
    });
    const html = renderToStaticMarkup(
      createElement(ValueTreeMathmlRenderer, {
        sheet: parsed,
        valueTree: parsed.symbols[0].valueTree,
        viewOptions: {},
        noRootContainer: true,
      }),
    );
    expect(htmlText(html)).toBe(
      `( ( 1 ) xor ( 2 ) ) ${functionId === 'fg.and' ? 'and' : 'or'} 3`,
    );
  },
);

test.each([
  {
    name: 'uminus self-cycle',
    nodes: [
      { kind: 'function', key: 'k', functionId: 'fg.uminus', argKeys: ['k'] },
    ] satisfies SheetValueNode[],
  },
  {
    name: 'right-spine add cycle',
    nodes: [
      {
        kind: 'function',
        key: 'k',
        functionId: 'fg.add',
        argKeys: ['a', 'k'],
      },
      { kind: 'literal', key: 'a', value: { kind: 'number', value: 1 } },
    ] satisfies SheetValueNode[],
  },
  {
    name: 'two-node cycle',
    nodes: [
      { kind: 'function', key: 'k', functionId: 'fg.abs', argKeys: ['b'] },
      { kind: 'function', key: 'b', functionId: 'fg.abs', argKeys: ['k'] },
    ] satisfies SheetValueNode[],
  },
  {
    name: 'named function cycle',
    nodes: [
      { kind: 'function', key: 'k', functionId: 'fg.max', argKeys: ['k'] },
    ] satisfies SheetValueNode[],
  },
])(
  'throws deterministically when rendering unvalidated $name',
  ({ nodes }) => {
    const cyclicSheet: SheetDocument = {
      ...sheet,
      symbols: [
        {
          ...sheet.symbols[0],
          valueTree: { rootKey: 'k', result: { kind: 'empty' }, nodes },
        },
      ],
    };

    expect(() =>
      renderToStaticMarkup(createElement(FormulaSheet, { sheet: cyclicSheet })),
    ).toThrow("Recursive formula node 'k'");
  },
);

test('renders a chained-comparison DAG with shared operand key', () => {
  const dagSheet = SheetDocumentSchema.parse({
    ...sheet,
    symbols: [
      ...sheet.symbols,
      {
        ...sheet.symbols[0],
        id: 'range',
        glyph: 'r',
        valueTree: {
          rootKey: 'and',
          result: { kind: 'boolean', value: true },
          nodes: [
            { kind: 'literal', key: 'zero', value: { kind: 'number', value: 0 } },
            { kind: 'symbol', key: 'x', symbolId: 'side-length' },
            { kind: 'literal', key: 'ten', value: { kind: 'number', value: 100 } },
            { kind: 'function', key: 'lt1', functionId: 'fg.lt', argKeys: ['zero', 'x'] },
            { kind: 'function', key: 'lt2', functionId: 'fg.lt', argKeys: ['x', 'ten'] },
            { kind: 'function', key: 'and', functionId: 'fg.and', argKeys: ['lt1', 'lt2'] },
          ],
        },
      },
    ],
  });
  const html = renderToStaticMarkup(
    createElement(ValueTreeMathmlRenderer, {
      sheet: dagSheet,
      valueTree: dagSheet.symbols[1].valueTree,
      viewOptions: {},
      noRootContainer: true,
    }),
  );

  expect(htmlText(html).replaceAll('&lt;', '<')).toBe('0 < a t and a t < 100');
});

test('renders sheets when a user section collides with the default synthetic root ID', () => {
  const vt = createSheetFromValueTreeJson(
    {
      sections: [
        {
          id: 'foo-sheet',
          title: 'User section',
          symbols: [{ id: 'x', valueTree: [{ key: 'k', literal: 1 }] }],
        },
      ],
    },
    { id: 'foo', label: 'Foo' },
  );
  expect(
    htmlText(renderToStaticMarkup(createElement(FormulaSheet, { sheet: vt.sheet }))),
  ).toContain('User section');

  const cso = createSheetFromCalculationSourceJson(
    {
      schemaVersion: '1.0.0',
      title: 'T',
      source: { id: 'src', metadata: {} },
      rootSectionIds: ['src-root-section', 's2'],
      sections: [
        { id: 'src-root-section', title: 'S1', items: [] },
        { id: 's2', title: 'S2', items: [] },
      ],
    },
    { id: 'src', label: 'Src' },
  );
  const csoText = htmlText(
    renderToStaticMarkup(createElement(FormulaSheet, { sheet: cso.sheet })),
  );
  expect(csoText).toContain('S1');
  expect(csoText).toContain('S2');
});

test('keeps integer numericKind exact without scientific rounding while stripping trailing float zeros', () => {
  const numericSheet = SheetDocumentSchema.parse({
    ...sheet,
    sections: [
      {
        id: 'root',
        title: 'Numbers',
        items: [
          { kind: 'symbol', id: 'int-input' },
          { kind: 'symbol', id: 'int-sum' },
          { kind: 'symbol', id: 'int-large' },
          { kind: 'symbol', id: 'float-input' },
          { kind: 'symbol', id: 'float-frac' },
        ],
      },
    ],
    symbols: [
      {
        id: 'int-input',
        glyph: 'f_y',
        description: 'Nominal grade',
        valueTree: {
          rootKey: 'v',
          result: { kind: 'number', value: 355, numericKind: 'int' },
          nodes: [
            {
              kind: 'literal',
              key: 'v',
              value: { kind: 'number', value: 355, numericKind: 'int' },
            },
          ],
        },
      },
      {
        id: 'int-sum',
        glyph: 'n',
        description: 'Adjusted count',
        valueTree: {
          rootKey: 'add',
          result: { kind: 'number', value: 356, numericKind: 'int' },
          nodes: [
            {
              kind: 'function',
              key: 'add',
              functionId: 'fg.add',
              argKeys: ['base', 'one'],
            },
            { kind: 'symbol', key: 'base', symbolId: 'int-input' },
            {
              kind: 'literal',
              key: 'one',
              value: { kind: 'number', value: 1, numericKind: 'int' },
            },
          ],
        },
      },
      {
        id: 'int-large',
        glyph: 'N',
        description: 'Large count',
        valueTree: {
          rootKey: 'v',
          result: { kind: 'number', value: 1_234_567, numericKind: 'int' },
          nodes: [
            {
              kind: 'literal',
              key: 'v',
              value: { kind: 'number', value: 1_234_567, numericKind: 'int' },
            },
          ],
        },
      },
      {
        id: 'float-input',
        glyph: 'k',
        description: 'Unit factor',
        valueTree: {
          rootKey: 'v',
          result: { kind: 'number', value: 1 },
          nodes: [
            { kind: 'literal', key: 'v', value: { kind: 'number', value: 1 } },
          ],
        },
      },
      {
        id: 'float-frac',
        glyph: 'c',
        description: 'Fractional factor',
        valueTree: {
          rootKey: 'v',
          result: { kind: 'number', value: 1.25 },
          nodes: [
            {
              kind: 'literal',
              key: 'v',
              value: { kind: 'number', value: 1.25 },
            },
          ],
        },
      },
    ],
  });

  const html = renderToStaticMarkup(
    createElement(FormulaSheet, { sheet: numericSheet }),
  );
  const text = htmlText(html);

  expect(text).not.toContain('355.00');
  expect(text).not.toContain('356.00');
  expect(text).not.toContain('1.00');
  expect(html).toContain('>355<');
  expect(html).toContain('>356<');
  expect(html).toContain('>1\u2009234\u2009567<');
  expect(html).not.toContain('1.235');
  expect(html).toContain('<mn>355</mn>');
  expect(html).toContain('<mn>1</mn>');
  expect(text).toContain('Unit factor k = 1');
  expect(text).toContain('Fractional factor c = 1.25');
});

test('formats scientific notation in substitutions without double parentheses and fences power bases', () => {
  const sciSheet = SheetDocumentSchema.parse({
    ...sheet,
    sections: [{ id: 'root', title: 'Scientific', items: [] }],
    symbols: [
      {
        id: 'big',
        glyph: 'I',
        description: 'Large value',
        valueTree: {
          rootKey: 'v',
          result: { kind: 'number', value: 1_234_000 },
          nodes: [
            {
              kind: 'literal',
              key: 'v',
              value: { kind: 'number', value: 1_234_000 },
            },
          ],
        },
      },
      {
        id: 'neg-big',
        glyph: 'M',
        description: 'Negative large value',
        valueTree: {
          rootKey: 'v',
          result: { kind: 'number', value: -19_530_000 },
          nodes: [
            {
              kind: 'literal',
              key: 'v',
              value: { kind: 'number', value: -19_530_000 },
            },
          ],
        },
      },
      {
        id: 'sum',
        glyph: 'S',
        description: 'Sum with negative scientific',
        valueTree: {
          rootKey: 'add',
          result: { kind: 'number', value: -19_529_995 },
          nodes: [
            {
              kind: 'function',
              key: 'add',
              functionId: 'fg.add',
              argKeys: ['left', 'right'],
            },
            {
              kind: 'literal',
              key: 'left',
              value: { kind: 'number', value: 5 },
            },
            { kind: 'symbol', key: 'right', symbolId: 'neg-big' },
          ],
        },
      },
      {
        id: 'squared',
        glyph: 'Q',
        description: 'Squared scientific',
        valueTree: {
          rootKey: 'pow',
          result: { kind: 'number', value: 1_234_000 ** 2 },
          nodes: [
            {
              kind: 'function',
              key: 'pow',
              functionId: 'fg.pow',
              argKeys: ['base', 'exp'],
            },
            { kind: 'symbol', key: 'base', symbolId: 'big' },
            {
              kind: 'literal',
              key: 'exp',
              value: { kind: 'number', value: 2, numericKind: 'int' },
            },
          ],
        },
      },
    ],
  });

  const renderSym = (index: number) =>
    renderToStaticMarkup(
      createElement(ValueTreeMathmlRenderer, {
        sheet: sciSheet,
        valueTree: sciSheet.symbols[index].valueTree,
        viewOptions: { numerical: true },
        noRootContainer: true,
      }),
    );

  const bigHtml = renderSym(0);
  expect(bigHtml).toBe(
    '<mrow><mn>1.234</mn><mo lspace="0.15em" rspace="0.15em">×</mo><msup><mn>10</mn><mn>6</mn></msup></mrow>',
  );
  expect(bigHtml).not.toContain('e+');

  const sumHtml = renderSym(2);
  expect(htmlText(sumHtml)).toBe('5 + ( −1.953 × 10 7 )');
  expect(sumHtml).not.toContain('((');
  expect(sumHtml).not.toContain('e+');
  expect(sumHtml.match(/<mo fence="true">\(<\/mo>/g)).toHaveLength(1);
  expect(sumHtml.match(/<mo fence="true">\)<\/mo>/g)).toHaveLength(1);

  const powHtml = renderSym(3);
  expect(htmlText(powHtml)).toBe('( 1.234 × 10 6 ) 2');
  expect(powHtml.match(/<mo fence="true">\(<\/mo>/g)).toHaveLength(1);
  expect(powHtml.match(/<mo fence="true">\)<\/mo>/g)).toHaveLength(1);
});

test('wraps only the leading negative factor in added or subtracted products and 3-arg additions', () => {
  const productSheet = SheetDocumentSchema.parse({
    ...sheet,
    sections: [{ id: 'root', title: 'Products', items: [] }],
    symbols: [
      {
        id: 'neg-a',
        glyph: 'c_1',
        description: 'Negative factor',
        valueTree: {
          rootKey: 'v',
          result: { kind: 'number', value: -4.35 },
          nodes: [
            {
              kind: 'literal',
              key: 'v',
              value: { kind: 'number', value: -4.35 },
            },
          ],
        },
      },
      {
        id: 'neg-b',
        glyph: 'c_2',
        description: 'Small negative factor',
        valueTree: {
          rootKey: 'v',
          result: { kind: 'number', value: -0.00444 },
          nodes: [
            {
              kind: 'literal',
              key: 'v',
              value: { kind: 'number', value: -0.00444 },
            },
          ],
        },
      },
      {
        id: 'add-prod',
        glyph: 'y_1',
        description: 'Added negative-leading product',
        valueTree: {
          rootKey: 'add',
          result: { kind: 'number', value: 0 },
          nodes: [
            {
              kind: 'function',
              key: 'add',
              functionId: 'fg.add',
              argKeys: ['a', 'prod'],
            },
            { kind: 'literal', key: 'a', value: { kind: 'number', value: 10 } },
            {
              kind: 'function',
              key: 'prod',
              functionId: 'fg.multiply',
              argKeys: ['c1', 'x'],
            },
            { kind: 'symbol', key: 'c1', symbolId: 'neg-a' },
            {
              kind: 'literal',
              key: 'x',
              value: { kind: 'number', value: 59.01 },
            },
          ],
        },
      },
      {
        id: 'sub-prod',
        glyph: 'y_2',
        description: 'Subtracted negative-leading product',
        valueTree: {
          rootKey: 'sub',
          result: { kind: 'number', value: 0 },
          nodes: [
            {
              kind: 'function',
              key: 'sub',
              functionId: 'fg.subtract',
              argKeys: ['a', 'prod'],
            },
            { kind: 'literal', key: 'a', value: { kind: 'number', value: 10 } },
            {
              kind: 'function',
              key: 'prod',
              functionId: 'fg.multiply',
              argKeys: ['c2', 'r'],
            },
            { kind: 'symbol', key: 'c2', symbolId: 'neg-b' },
            {
              kind: 'literal',
              key: 'r',
              value: { kind: 'number', value: 3, numericKind: 'int' },
            },
          ],
        },
      },
      {
        id: 'nested-prod',
        glyph: 'y_3',
        description: 'Added nested negative-leading product',
        valueTree: {
          rootKey: 'add',
          result: { kind: 'number', value: 0 },
          nodes: [
            {
              kind: 'function',
              key: 'add',
              functionId: 'fg.add',
              argKeys: ['a', 'outer'],
            },
            { kind: 'literal', key: 'a', value: { kind: 'number', value: 10 } },
            {
              kind: 'function',
              key: 'outer',
              functionId: 'fg.multiply',
              argKeys: ['inner', 'two'],
            },
            {
              kind: 'function',
              key: 'inner',
              functionId: 'fg.multiply',
              argKeys: ['c1', 'x'],
            },
            { kind: 'symbol', key: 'c1', symbolId: 'neg-a' },
            {
              kind: 'literal',
              key: 'x',
              value: { kind: 'number', value: 59.01 },
            },
            {
              kind: 'literal',
              key: 'two',
              value: { kind: 'number', value: 2, numericKind: 'int' },
            },
          ],
        },
      },
    ],
  });

  const addNumeric = renderToStaticMarkup(
    createElement(ValueTreeMathmlRenderer, {
      sheet: productSheet,
      valueTree: productSheet.symbols[2].valueTree,
      viewOptions: { numerical: true },
      noRootContainer: true,
    }),
  );
  expect(htmlText(addNumeric)).toBe('10 + ( −4.35 ) ⋅ 59.01');
  expect(htmlText(addNumeric)).not.toContain('+ −');
  expect(addNumeric.match(/<mo fence="true">\(<\/mo>/g)).toHaveLength(1);

  const subNumeric = renderToStaticMarkup(
    createElement(ValueTreeMathmlRenderer, {
      sheet: productSheet,
      valueTree: productSheet.symbols[3].valueTree,
      viewOptions: { numerical: true },
      noRootContainer: true,
    }),
  );
  expect(htmlText(subNumeric)).toBe('10 − ( −0.00444 ) ⋅ 3');
  expect(htmlText(subNumeric)).not.toContain('− −');
  expect(subNumeric.match(/<mo fence="true">\(<\/mo>/g)).toHaveLength(1);

  const nestedNumeric = renderToStaticMarkup(
    createElement(ValueTreeMathmlRenderer, {
      sheet: productSheet,
      valueTree: productSheet.symbols[4].valueTree,
      viewOptions: { numerical: true },
      noRootContainer: true,
    }),
  );
  expect(htmlText(nestedNumeric)).toBe('10 + ( −4.35 ) ⋅ 59.01 ⋅ 2');
  expect(nestedNumeric.match(/<mo fence="true">\(<\/mo>/g)).toHaveLength(1);

  const negNode: SheetValueNode = {
    kind: 'literal',
    key: 'neg',
    value: { kind: 'number', value: -2 },
  };
  for (const parentFunctionId of [
    'fg.add',
    'fg.subtract',
    'fg.multiply',
  ] as const) {
    expect(
      requiresExplicitOperandGroup({
        sheet: productSheet,
        node: negNode,
        numerical: true,
        literalsAsDrafts: false,
        parentFunctionId,
        argumentIndex: 0,
      }),
    ).toBe(false);
    expect(
      requiresExplicitOperandGroup({
        sheet: productSheet,
        node: negNode,
        numerical: true,
        literalsAsDrafts: false,
        parentFunctionId,
        argumentIndex: 1,
      }),
    ).toBe(true);
    expect(
      requiresExplicitOperandGroup({
        sheet: productSheet,
        node: negNode,
        numerical: true,
        literalsAsDrafts: false,
        parentFunctionId,
        argumentIndex: 2,
      }),
    ).toBe(true);
  }
});

import {
  assertNever,
  type NotationExpression,
  type NotationNode,
  parseNotation,
  type SheetDocument,
} from '@cs-object/core';
import { AsciiMathView, FormulaSheet } from '@cs-object/react';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, test } from 'vitest';

type ShowcaseConsumer = 'notation' | 'optional-unit';
type ShowcaseExpectation = 'rendered' | 'error';

type ShowcaseRenderCase = {
  readonly label: string;
  readonly expression: string;
  readonly consumer: ShowcaseConsumer;
  readonly expected: ShowcaseExpectation;
};

type MathElementName =
  | 'mi'
  | 'mn'
  | 'mo'
  | 'mtext'
  | 'mfrac'
  | 'msub'
  | 'msup'
  | 'msubsup'
  | 'mover';

type MathElementCounts = Record<MathElementName, number>;

const mathElementNames: readonly MathElementName[] = [
  'mi',
  'mn',
  'mo',
  'mtext',
  'mfrac',
  'msub',
  'msup',
  'msubsup',
  'mover',
];

const emptyElementCounts = (): MathElementCounts => ({
  mi: 0,
  mn: 0,
  mo: 0,
  mtext: 0,
  mfrac: 0,
  msub: 0,
  msup: 0,
  msubsup: 0,
  mover: 0,
});

const addNodeCounts = (counts: MathElementCounts, node: NotationNode): void => {
  switch (node.kind) {
    case 'identifier': {
      counts.mi += 1;
      return;
    }
    case 'number': {
      counts.mn += 1;
      return;
    }
    case 'operator': {
      counts.mo += 1;
      return;
    }
    case 'text': {
      counts.mtext += 1;
      return;
    }
    case 'group': {
      if (node.fence !== 'none') {
        counts.mo += 2;
      }
      addExpressionCounts(counts, node.body);
      return;
    }
    case 'fraction': {
      counts.mfrac += 1;
      addNodeCounts(counts, node.numerator);
      addNodeCounts(counts, node.denominator);
      return;
    }
    case 'subscript': {
      counts.msub += 1;
      addNodeCounts(counts, node.base);
      addNodeCounts(counts, node.subscript);
      return;
    }
    case 'superscript': {
      counts.msup += 1;
      addNodeCounts(counts, node.base);
      addNodeCounts(counts, node.superscript);
      return;
    }
    case 'subsup': {
      counts.msubsup += 1;
      addNodeCounts(counts, node.base);
      addNodeCounts(counts, node.subscript);
      addNodeCounts(counts, node.superscript);
      return;
    }
    case 'overbar': {
      counts.mover += 1;
      counts.mo += 1;
      addNodeCounts(counts, node.base);
      return;
    }
    default:
      assertNever(node);
  }
};

const addExpressionCounts = (
  counts: MathElementCounts,
  expression: NotationExpression,
): void => {
  for (const node of expression) {
    addNodeCounts(counts, node);
  }
};

const countElements = (html: string, element: MathElementName): number =>
  html.match(new RegExp(`<${element}(?: |>)`, 'g'))?.length ?? 0;

const rendered = (
  label: string,
  expression: string,
  consumer: ShowcaseConsumer = 'notation',
): ShowcaseRenderCase => ({
  label,
  expression,
  consumer,
  expected: 'rendered',
});

const parseError = (
  label: string,
  expression: string,
  consumer: ShowcaseConsumer = 'notation',
): ShowcaseRenderCase => ({
  label,
  expression,
  consumer,
  expected: 'error',
});

const showcaseRenderCases: readonly ShowcaseRenderCase[] = [
  // Variables And Text
  rendered('Single lowercase', 'b'),
  rendered('Single uppercase', 'M'),
  rendered('Multi-letter word', 'width'),
  rendered('Mixed case word', 'Mcr'),
  rendered('Adjacent words', 'Delta c'),
  rendered('Adjacent number', 'x1'),
  rendered('Repeated token', 'ccc'),
  rendered('Quoted text', '"gross area"'),
  rendered('Escaped quote', '"quote \\"inside\\""'),
  rendered('Percent character', '%'),
  rendered('Hyphenated text', 'f-ck'),

  // Numbers
  rendered('Integer', '123'),
  rendered('Decimal', '3.14'),
  rendered('Trailing decimal', '3.'),
  rendered('Leading decimal', '.5'),
  rendered('Negative integer', '-12'),
  rendered('Negative decimal', '-0.5'),
  rendered('Zero', '0'),
  rendered('Scientific notation text', '1e3'),
  rendered('NaN text', 'NaN'),
  rendered('Infinity text', 'Infinity'),

  // Subscripts And Superscripts
  rendered('Subscript', 'f_ck'),
  rendered('Superscript', 'mm^2'),
  rendered('Subscript and power', 'x_i^2'),
  rendered('Power then subscript', 'x^2_i'),
  rendered('Brace subscript', 'c_{min,dur}'),
  rendered('Brace superscript', 'A^{alpha+1}'),
  rendered('Both grouped', 'x_{a+b}^{n-1}'),
  rendered('Nested brace script', 'x_{{a+b}}'),
  rendered('Greek subscript', 'Delta c_{dur,gamma}'),
  rendered('Backslash Greek script', '\\Delta c_{dur,\\gamma}'),
  rendered('Whitespace after marker', 'x_ {i}'),
  rendered('Dangling subscript marker', 'x_'),
  rendered('Paren script fallback', 'omega_(abc)'),
  rendered('Square script fallback', 'x_[abc]'),

  // Fractions And Groups
  rendered('Simple fraction', '1/3'),
  rendered('Symbol fraction', 'a/b'),
  rendered('Visible paren group', '(a+b)'),
  rendered('Visible square group', '[a+b]'),
  rendered('Unit fraction', 'kN/m^2'),
  rendered('Grouped fraction', '{a+b}/{c+d}'),
  rendered('Visible numerator group', '(M1+M2)/m_3'),
  rendered('Invisible numerator group', '{M1+M2}/m_3'),
  rendered('Grouped numerator', '{M_cr+M_Rd}/M_Ed'),
  rendered('Grouped denominator', 'a/{b+c}'),
  rendered('Grouped product', '{b*h}/12'),
  rendered('Nested grouped fraction', '{{a+b}/c}/d'),
  rendered('Leading slash', '/a'),
  parseError('Missing denominator', 'a/'),
  parseError('Unclosed group', '{a+b'),
  parseError('Empty group', '{}'),

  // Greek Letters
  rendered('Lowercase core', 'alpha beta gamma delta'),
  rendered('Lowercase extended', 'zeta eta theta iota kappa'),
  rendered('Lowercase tail', 'lambda mu nu xi pi rho sigma tau'),
  rendered('Lowercase variants', 'epsilon varepsilon vartheta phi varphi'),
  rendered('Lowercase final', 'upsilon chi psi omega'),
  rendered('Uppercase core', 'Gamma Delta Theta Lambda Xi'),
  rendered('Uppercase tail', 'Pi Sigma Phi Psi Omega'),
  rendered('Backslash lowercase', '\\alpha \\delta \\omega'),
  rendered('Single backslash Greek', '\\delta'),
  rendered('Backslash uppercase', '\\Delta \\Omega'),
  rendered('Unsupported backslash word', '\\betaValue'),

  // Known Alias Sweep
  rendered('Products', '* cdot ** ast *** star'),
  rendered('Division aliases', '// backslash setminus -: div'),
  rendered('Times aliases', 'xx times |>< ><| |><|'),
  rendered('Circle operators', '@ circ o+ oplus ox otimes o. odot'),
  rendered('Large operators', 'sum prod int oint'),
  rendered('Calculus aliases', 'del partial grad nabla'),
  rendered('And word', 'and'),
  rendered('Or word', 'or'),
  rendered('If word', 'if'),
  rendered('Negation aliases', 'not neg'),
  rendered('Logic quantifiers', 'AA forall EE exists'),
  rendered('Bottom symbol alias', '_|_'),
  rendered('Bottom word alias', 'bot'),
  rendered('Top symbol alias', 'TT'),
  rendered('Top word alias', 'top'),
  rendered('Implication aliases', '=> implies <=> iff'),
  rendered('Set aliases', 'nn cap nnn bigcap uu cup uuu bigcup'),
  rendered('Membership aliases', 'in !in notin sub subset sube subseteq'),
  rendered('Superset aliases', 'sup supset supe supseteq'),
  rendered('Relation aliases', '= != ne < lt > gt <= le >= ge'),
  rendered('Advanced relations', 'll gg -< prec -<= preceq >- succ >-= succeq'),
  rendered('Equivalence aliases', '-= equiv ~= cong ~~ approx prop propto'),
  rendered('Arrow aliases', '-> to rarr larr harr rArr lArr hArr'),
  rendered('Advanced arrows', '>-> ->> >->> |->'),
  rendered('Geometry aliases', '/_ angle /_\\ triangle diamond square frown'),
  rendered('Left floors and ceilings', '|__ lfloor |~ lceiling'),
  rendered('Right floors and ceilings', '__| rfloor ~| rceiling'),
  rendered('Number sets', 'CC NN QQ RR ZZ'),
  rendered(
    'Dots and constants',
    "oo infty aleph :. therefore :' because vdots ddots",
  ),

  // Units
  rendered('Length', 'mm', 'optional-unit'),
  rendered('Area', 'mm^2', 'optional-unit'),
  rendered('Volume', 'm^3', 'optional-unit'),
  rendered('Stress', 'N/mm^2', 'optional-unit'),
  rendered('Moment', 'kN*m', 'optional-unit'),
  rendered('Acceleration', 'm/s^2', 'optional-unit'),
  rendered('Percent unit', '%', 'optional-unit'),
  rendered('Degree abbreviation', 'degC', 'optional-unit'),
  parseError('Malformed sheet unit', 'N/', 'optional-unit'),

  // Regression Guards
  rendered('Slash alias after operand', 'a // b'),
  rendered('Angle alias after operand', 'a /_ b'),
  rendered('Triangle alias after operand', 'a /_\\ b'),
  rendered('Conjunction alias after operand', 'a ^^ b'),
  rendered('Bottom alias after operand', 'x _|_ y'),
  rendered('Word beginning ox', 'oxygen'),
  rendered('Word beginning oo', 'ooops'),
  rendered('Word beginning xx', 'xxValue'),
  rendered('Unsupported command with alias prefix', '\\ox'),
  rendered('Scalar roles', '123 + sum "x"'),
  rendered('Supplementary Unicode scalar', '𝛼'),

  // Intentional Literal Fallback
  rendered('Command word', 'sqrt x'),
  rendered('Backslash command', '\\sqrt x'),
  rendered('Binary command text', 'frac a b'),
  rendered('Root command text', 'root 3 x'),
  rendered('Color command text', 'color red x'),
  rendered('Font command text', 'bb x'),
  rendered('Old angle group', '(:a+b:)'),
  rendered('Old brace marker group', '{:a+b:}'),
  rendered('Comma sequence', 'a,b:c'),

  // Invalid Inputs
  parseError('Empty expression', ''),
  parseError('Unclosed quote', '"gross area'),
  parseError('Only open brace', '{'),
  parseError('Only fraction numerator', 'a/'),
  parseError('Brace without expression', '{}/a'),
];

const renderCase = (item: ShowcaseRenderCase): string =>
  renderToStaticMarkup(
    createElement(AsciiMathView, {
      expression: item.expression,
      optional: item.consumer === 'optional-unit',
    }),
  );

const sheetWithUnit = (unit: string): SheetDocument => ({
  id: 'optional-unit-consumer',
  title: 'Optional unit consumer',
  rootSectionId: 'root',
  sections: [
    {
      id: 'root',
      title: 'Optional unit consumer',
      items: [{ kind: 'symbol', id: 'force' }],
    },
  ],
  symbols: [
    {
      id: 'force',
      glyph: 'F',
      description: 'Force',
      unit,
      valueTree: {
        rootKey: 'value',
        result: { kind: 'number', value: 1 },
        nodes: [
          {
            kind: 'literal',
            key: 'value',
            value: { kind: 'number', value: 1 },
          },
        ],
      },
    },
  ],
});

describe('AsciiMathView and FormulaSheet showcase MathML conformance', () => {
  test('covers the complete 125-case showcase matrix', () => {
    expect(showcaseRenderCases).toHaveLength(125);
    expect(
      showcaseRenderCases.filter(({ expected }) => expected === 'rendered'),
    ).toHaveLength(116);
    expect(
      showcaseRenderCases.filter(({ expected }) => expected === 'error'),
    ).toHaveLength(9);
  });

  test('renders every successfully parsed node with its matching MathML element', () => {
    for (const item of showcaseRenderCases) {
      const html = renderCase(item);
      const parsed = parseNotation(item.expression);

      if (item.expected === 'error') {
        expect(parsed.ok, item.label).toBe(false);
        expect(html, item.label).toContain('<mi mathcolor="red">?</mi>');
        continue;
      }

      expect(parsed.ok, item.label).toBe(true);
      if (!parsed.ok) {
        continue;
      }

      expect(html, item.label).not.toContain('mathcolor="red"');
      const expectedCounts = emptyElementCounts();
      addExpressionCounts(expectedCounts, parsed.value);
      for (const element of mathElementNames) {
        expect(countElements(html, element), `${item.label}: ${element}`).toBe(
          expectedCounts[element],
        );
      }
    }
  });

  test('renders every unit case through the FormulaSheet optional-unit path', () => {
    const optionalUnitCases = showcaseRenderCases.filter(
      ({ consumer }) => consumer === 'optional-unit',
    );
    expect(optionalUnitCases).toHaveLength(9);

    for (const item of optionalUnitCases) {
      const html = renderToStaticMarkup(
        createElement(FormulaSheet, {
          sheet: sheetWithUnit(item.expression),
        }),
      );
      const parsed = parseNotation(item.expression);

      if (item.expected === 'error') {
        expect(html, item.label).toContain('<mi mathcolor="red">?</mi>');
        continue;
      }

      expect(parsed.ok, item.label).toBe(true);
      if (!parsed.ok) {
        continue;
      }
      const expectedCounts = emptyElementCounts();
      addExpressionCounts(expectedCounts, parsed.value);
      const uprightIdentifierCount =
        html.match(/<mi mathvariant="normal">/g)?.length ?? 0;
      expect(uprightIdentifierCount, item.label).toBe(expectedCounts.mi);
    }

    const emptyHtml = renderToStaticMarkup(
      createElement(FormulaSheet, { sheet: sheetWithUnit('') }),
    );

    expect(emptyHtml).not.toContain('<mi mathcolor="red">?</mi>');
  });
});

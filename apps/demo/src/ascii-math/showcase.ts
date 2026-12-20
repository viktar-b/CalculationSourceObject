export type AsciiMathShowcaseConsumer = 'notation' | 'optional-unit';

export type AsciiMathShowcaseExample = {
  readonly consumer: AsciiMathShowcaseConsumer;
  readonly label: string;
  readonly expression: string;
  readonly note: string;
};

export type AsciiMathShowcaseGroup = {
  readonly title: string;
  readonly description: string;
  readonly examples: readonly AsciiMathShowcaseExample[];
};

const notation = (
  label: string,
  expression: string,
  note: string,
): AsciiMathShowcaseExample => ({
  consumer: 'notation',
  label,
  expression,
  note,
});

const unit = (
  label: string,
  expression: string,
  note: string,
): AsciiMathShowcaseExample => ({
  consumer: 'optional-unit',
  label,
  expression,
  note,
});

export const asciiMathPlaygroundPresets: readonly {
  readonly label: string;
  readonly expression: string;
}[] = [
  { label: 'Subscript', expression: 'M_cr' },
  { label: 'Grouped subscript', expression: 'c_{min,dur}' },
  { label: 'Fraction', expression: '{M_cr+M_Rd}/M_Ed' },
  { label: 'Greek', expression: 'Delta c_{dur,gamma}' },
  { label: 'Overbar', expression: 'bar(lambda)_{p}' },
  { label: 'Unit', expression: 'N/mm^2' },
];

export const asciiMathShowcaseGroups: readonly AsciiMathShowcaseGroup[] = [
  {
    title: 'Variables And Scripts',
    description:
      'Identifiers, quoted labels, subscripts, superscripts, and overbars.',
    examples: [
      notation('Subscript', 'f_ck', 'Single-token subscript for symbol glyphs'),
      notation('Subscript and power', 'x_i^2', 'Subscript before superscript'),
      notation(
        'Grouped subscript',
        'c_{min,dur}',
        'Braces group multi-token scripts invisibly',
      ),
      notation(
        'Both grouped',
        'x_{a+b}^{n-1}',
        'Grouped expressions in both subscript and superscript',
      ),
      notation(
        'Overbar accent',
        'bar(lambda)_{p}',
        'Overbar accent with a grouped subscript',
      ),
      notation(
        'Quoted label',
        '"gross area"',
        'Quoted text preserves spaces as literal prose',
      ),
    ],
  },
  {
    title: 'Fractions And Groups',
    description:
      'Braces group invisibly; parentheses and square brackets render visibly.',
    examples: [
      notation('Simple fraction', 'a/b', 'Single item over single item'),
      notation(
        'Visible numerator group',
        '(M1+M2)/m_3',
        'Parentheses stay visible around the grouped numerator',
      ),
      notation(
        'Invisible numerator group',
        '{M_cr+M_Rd}/M_Ed',
        'Braces expand the numerator without visible fences',
      ),
      notation(
        'Nested fraction',
        '{{a+b}/c}/d',
        'Nested invisible groups compose cleanly',
      ),
      notation(
        'Bracketed group',
        '[a+b]',
        'Square brackets render as visible fences',
      ),
    ],
  },
  {
    title: 'Greek And Operators',
    description:
      'Plain and backslash Greek aliases, relations, arrows, and operator symbols.',
    examples: [
      notation(
        'Greek letters',
        'alpha beta gamma Delta Omega',
        'Plain Greek aliases render as Unicode glyphs',
      ),
      notation(
        'Backslash Greek',
        '\\Delta c_{dur,\\gamma}',
        'Backslash-prefixed Greek aliases also resolve in scripts',
      ),
      notation(
        'Products and relations',
        'a * b <= c != d',
        'Common arithmetic and comparison aliases',
      ),
      notation(
        'Quantifiers and arrows',
        'forall x in RR => x -> infty',
        'Logic, set membership, number sets, and arrows',
      ),
    ],
  },
  {
    title: 'Units',
    description:
      'Unit strings use the same parser and render identifier letters upright in FormulaSheet.',
    examples: [
      unit('Length', 'mm', 'Plain upright unit word'),
      unit('Area', 'mm^2', 'Powered upright unit'),
      unit('Stress', 'N/mm^2', 'Fractional compound unit'),
      unit('Moment', 'kN*m', 'Compound unit product'),
      unit('Percent', '%', 'Literal punctuation fallback'),
      unit(
        'Malformed unit',
        'N/',
        'Malformed supplied units remain visible as a red question mark',
      ),
    ],
  },
  {
    title: 'Fallbacks And Errors',
    description:
      'Unsupported commands stay literal; malformed syntax renders an explicit error marker.',
    examples: [
      notation(
        'Literal command text',
        'sqrt x',
        'Unsupported commands stay textual instead of silently rewriting',
      ),
      notation(
        'Parenthesized script fallback',
        'omega_(abc)',
        'Use braces for multi-token scripts; parentheses stay visible',
      ),
      notation(
        'Missing denominator',
        'a/',
        'Incomplete fraction renders as a red question mark',
      ),
      notation(
        'Unclosed group',
        '{a+b',
        'Unclosed brace group renders as a red question mark',
      ),
    ],
  },
];

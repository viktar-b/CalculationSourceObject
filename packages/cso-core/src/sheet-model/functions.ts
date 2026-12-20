export const SheetOperatorAssociativity = {
  Left: 'left',
  Right: 'right',
} as const;

export type SheetOperatorAssociativity =
  (typeof SheetOperatorAssociativity)[keyof typeof SheetOperatorAssociativity];

export const SheetOperatorPriority = {
  LogicalOr: 1,
  LogicalAnd: 2,
  Equality: 3,
  Compare: 4,
  AddSubtract: 5,
  MultiplyDivide: 6,
  Exponentiation: 7,
} as const;

export type SheetOperatorPriority =
  (typeof SheetOperatorPriority)[keyof typeof SheetOperatorPriority];

export interface SheetBinaryOperator {
  readonly id: string;
  readonly glyph: string;
  readonly glyphPlaintext: string;
  readonly priority: SheetOperatorPriority;
  readonly associativity: SheetOperatorAssociativity;
  readonly parenthesizeEqualLeft?: boolean;
  readonly parenthesizeEqualRight?: boolean;
  readonly nary?: boolean;
}

export type SheetFunctionPlaintextKind =
  | 'conditional'
  | 'unary-minus'
  | 'logical-not'
  | 'logical-xor'
  | 'constant'
  | 'passthrough';

export interface SheetFunctionSpec {
  readonly id: string;
  readonly glyph: string;
  readonly operator?: SheetBinaryOperator;
  readonly plaintextKind?: SheetFunctionPlaintextKind;
}

const binaryOperator = (
  id: string,
  glyph: string,
  glyphPlaintext: string,
  priority: SheetOperatorPriority,
  options: {
    readonly associativity?: SheetOperatorAssociativity;
    readonly parenthesizeEqualLeft?: boolean;
    readonly parenthesizeEqualRight?: boolean;
    readonly nary?: boolean;
  } = {},
): SheetBinaryOperator => ({
  id,
  glyph,
  glyphPlaintext,
  priority,
  associativity: options.associativity ?? SheetOperatorAssociativity.Left,
  ...(options.parenthesizeEqualLeft ? { parenthesizeEqualLeft: true } : {}),
  ...(options.parenthesizeEqualRight ? { parenthesizeEqualRight: true } : {}),
  ...(options.nary ? { nary: true } : {}),
});

const comparisonOperatorOptions = {
  parenthesizeEqualLeft: true,
  parenthesizeEqualRight: true,
} as const;

export const sheetFunctionSpecs = [
  { id: 'fg.abs', glyph: 'abs' },
  { id: 'fg.acos', glyph: 'acos' },
  { id: 'fg.asin', glyph: 'asin' },
  { id: 'fg.atan', glyph: 'atan' },
  { id: 'fg.atan2', glyph: 'atan2' },
  {
    id: 'fg.add',
    glyph: '+',
    operator: binaryOperator(
      'fg.add',
      '+',
      '+',
      SheetOperatorPriority.AddSubtract,
    ),
  },
  {
    id: 'fg.and',
    glyph: 'and',
    operator: binaryOperator(
      'fg.and',
      'and',
      'and',
      SheetOperatorPriority.LogicalAnd,
      { nary: true },
    ),
  },
  { id: 'fg.ceil', glyph: 'ceil' },
  { id: 'fg.cnd', glyph: 'if', plaintextKind: 'conditional' },
  { id: 'fg.cos', glyph: 'cos' },
  { id: 'fg.cosh', glyph: 'cosh' },
  { id: 'fg.deg', glyph: 'deg' },
  {
    id: 'fg.divide',
    glyph: '/',
    operator: binaryOperator(
      'fg.divide',
      '\u00F7',
      '/',
      SheetOperatorPriority.MultiplyDivide,
      { parenthesizeEqualRight: true },
    ),
  },
  {
    id: 'fg.eq',
    glyph: '=',
    operator: binaryOperator(
      'fg.eq',
      '=',
      '==',
      SheetOperatorPriority.Equality,
      comparisonOperatorOptions,
    ),
  },
  { id: 'fg.exp', glyph: 'exp' },
  { id: 'fg.floor', glyph: 'floor' },
  {
    id: 'fg.ge',
    glyph: '>=',
    operator: binaryOperator(
      'fg.ge',
      '\u2265',
      '>=',
      SheetOperatorPriority.Compare,
      comparisonOperatorOptions,
    ),
  },
  {
    id: 'fg.gt',
    glyph: '>',
    operator: binaryOperator(
      'fg.gt',
      '>',
      '>',
      SheetOperatorPriority.Compare,
      comparisonOperatorOptions,
    ),
  },
  {
    id: 'fg.le',
    glyph: '<=',
    operator: binaryOperator(
      'fg.le',
      '\u2264',
      '<=',
      SheetOperatorPriority.Compare,
      comparisonOperatorOptions,
    ),
  },
  { id: 'fg.log', glyph: 'log' },
  { id: 'fg.hypot', glyph: 'hypot' },
  {
    id: 'fg.lt',
    glyph: '<',
    operator: binaryOperator(
      'fg.lt',
      '<',
      '<',
      SheetOperatorPriority.Compare,
      comparisonOperatorOptions,
    ),
  },
  { id: 'fg.max', glyph: 'max' },
  { id: 'fg.min', glyph: 'min' },
  {
    id: 'fg.multiply',
    glyph: '*',
    operator: binaryOperator(
      'fg.multiply',
      '\u22C5',
      '*',
      SheetOperatorPriority.MultiplyDivide,
    ),
  },
  {
    id: 'fg.ne',
    glyph: '!=',
    operator: binaryOperator(
      'fg.ne',
      '\u2260',
      '!=',
      SheetOperatorPriority.Equality,
      comparisonOperatorOptions,
    ),
  },
  { id: 'fg.not', glyph: 'not', plaintextKind: 'logical-not' },
  { id: 'fg.xor', glyph: 'xor', plaintextKind: 'logical-xor' },
  { id: 'fg.noop', glyph: '', plaintextKind: 'passthrough' },
  {
    id: 'fg.or',
    glyph: 'or',
    operator: binaryOperator(
      'fg.or',
      'or',
      'or',
      SheetOperatorPriority.LogicalOr,
      { nary: true },
    ),
  },
  { id: 'fg.pi', glyph: 'pi', plaintextKind: 'constant' },
  {
    id: 'fg.pow',
    glyph: '^',
    operator: binaryOperator(
      'fg.pow',
      '^',
      '**',
      SheetOperatorPriority.Exponentiation,
      {
        associativity: SheetOperatorAssociativity.Right,
        parenthesizeEqualLeft: true,
      },
    ),
  },
  { id: 'fg.rad', glyph: 'radians' },
  { id: 'fg.round', glyph: 'round' },
  { id: 'fg.sin', glyph: 'sin' },
  { id: 'fg.sinh', glyph: 'sinh' },
  { id: 'fg.sqrt', glyph: 'sqrt' },
  { id: 'fg.stub', glyph: '', plaintextKind: 'passthrough' },
  {
    id: 'fg.subtract',
    glyph: '\u2212',
    operator: binaryOperator(
      'fg.subtract',
      '\u2212',
      '-',
      SheetOperatorPriority.AddSubtract,
      { parenthesizeEqualRight: true },
    ),
  },
  { id: 'fg.uminus', glyph: '\u2212', plaintextKind: 'unary-minus' },
  { id: 'fg.tan', glyph: 'tan' },
  { id: 'fg.tanh', glyph: 'tanh' },
] as const satisfies readonly SheetFunctionSpec[];

export const sheetFunctionSpecsById = new Map<string, SheetFunctionSpec>(
  sheetFunctionSpecs.map((spec) => [spec.id, spec]),
);

export const supportedValueFunctionIds = new Set<string>(
  sheetFunctionSpecsById.keys(),
);

const functionIdPrefixPattern = /^fg\./;

export const getValueFunctionGlyph = (id: string): string =>
  sheetFunctionSpecsById.get(id)?.glyph ??
  id.replace(functionIdPrefixPattern, '');

export const getFunctionSpec = (id: string): SheetFunctionSpec | undefined =>
  sheetFunctionSpecsById.get(id);

export const getFunctionBinaryOperatorById = (
  id: string,
): SheetBinaryOperator | undefined => getFunctionSpec(id)?.operator;

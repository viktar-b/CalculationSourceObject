import {
  DEFAULT_RELATIVE_TOLERANCE,
  NUMERIC_POLICY_ID,
  derivedAbsoluteError,
  derivedEffectiveTolerance,
  normalizeZero,
  type ComparisonPurpose,
  type ComparisonRule,
  type Diagnostic,
  type ReferenceTolerance,
  type ScaleAwareComparison,
} from '../contracts/common.ts';
import { type NumericKind, numericValueIssue } from '../contracts/numbers.ts';
import type { ScaleAwareNumericPolicy } from '../contracts/reports.ts';
import { assertNever } from '../shared/assertNever.ts';
import { roundToDigits } from './round.ts';

export type NumericResult =
  | {
      readonly ok: true;
      readonly value: number;
      readonly numericKind?: NumericKind;
    }
  | {
      readonly ok: false;
      readonly code: string;
      readonly message: string;
      readonly valueDisplay?: Diagnostic['valueDisplay'];
    };
export type NumericFailure = Extract<NumericResult, { readonly ok: false }>;
export type OperationValidationResult = { readonly ok: true } | NumericFailure;

export const numericPolicy: Readonly<ScaleAwareNumericPolicy> = Object.freeze({
  policy: NUMERIC_POLICY_ID,
  absoluteTolerance: 0,
  relativeTolerance: DEFAULT_RELATIVE_TOLERANCE,
  numberDomain: 'finite-real-typed-safe-integer',
  exactIntegerPair: true,
  signedZeroEqual: true,
  cancellationScale: 'additive-operand-magnitude',
});

const maximumSafeInteger = BigInt(Number.MAX_SAFE_INTEGER);
const minimumSafeInteger = -maximumSafeInteger;

function numberDisplay(value: number): NonNullable<Diagnostic['valueDisplay']> {
  return {
    kind:
      Number.isFinite(value) && Number.isInteger(value)
        ? 'python-int'
        : 'python-float',
    text: Object.is(value, -0) ? '-0' : String(value),
  };
}

function failure(
  code: string,
  message: string,
  valueDisplay?: Diagnostic['valueDisplay'],
): NumericFailure {
  if (valueDisplay === undefined) {
    return { ok: false, code, message };
  }
  return { ok: false, code, message, valueDisplay };
}

export function validateNumber(
  value: number,
  numericKind?: NumericKind,
): NumericResult {
  const issue = numericValueIssue({ value, numericKind });
  if (issue) {
    return failure(
      issue.code,
      issue.message,
      issue.code === 'NUMERIC_KIND_MISMATCH' ? undefined : numberDisplay(value),
    );
  }
  if (numericKind === undefined) {
    return { ok: true, value };
  }
  return { ok: true, value, numericKind };
}

function unsafeInteger(value: bigint): NumericResult {
  const text = value.toString();
  return failure(
    'UNSUPPORTED_NUMERIC_RANGE',
    `Integer-valued operation result ${text} is outside the supported exact range.`,
    { kind: 'python-int', text },
  );
}

function validateExactInteger(
  value: bigint,
  binary64Value: number,
): NumericResult {
  if (value < minimumSafeInteger || value > maximumSafeInteger) {
    return unsafeInteger(value);
  }
  return { ok: true, value: binary64Value };
}

function add(left: number, right: number): NumericResult {
  if (Number.isInteger(left) && Number.isInteger(right)) {
    return validateExactInteger(BigInt(left) + BigInt(right), left + right);
  }
  return validateNumber(left + right);
}

function subtract(left: number, right: number): NumericResult {
  if (Number.isInteger(left) && Number.isInteger(right)) {
    return validateExactInteger(BigInt(left) - BigInt(right), left - right);
  }
  return validateNumber(left - right);
}

function multiply(left: number, right: number): NumericResult {
  if (Number.isInteger(left) && Number.isInteger(right)) {
    return validateExactInteger(BigInt(left) * BigInt(right), left * right);
  }
  return validateNumber(left * right);
}

function divide(left: number, right: number): NumericResult {
  if (right === 0) {
    return failure('DIVISION_BY_ZERO', 'Division by zero is not supported.');
  }
  return validateNumber(left / right);
}

function unitIntegerPower(base: number, exponent: number): number | undefined {
  if (base === 0) {
    return 0;
  }
  if (base === 1) {
    return 1;
  }
  if (base === -1) {
    return exponent % 2 === 0 ? 1 : -1;
  }
  return undefined;
}

function integerPower(base: number, exponent: number): NumericResult {
  if (exponent === 0) {
    return { ok: true, value: 1 };
  }
  const unitResult = unitIntegerPower(base, exponent);
  if (unitResult !== undefined) {
    return { ok: true, value: unitResult };
  }

  const factor = BigInt(base);
  let result = BigInt(1);
  for (let count = 0; count < exponent; count += 1) {
    result *= factor;
    if (result < minimumSafeInteger || result > maximumSafeInteger) {
      if (count + 1 === exponent) {
        return unsafeInteger(result);
      }
      const expression = `${base < 0 ? `(${base})` : String(base)} ** ${exponent}`;
      return failure(
        'UNSUPPORTED_NUMERIC_RANGE',
        `Exact result of ${base} raised to ${exponent} exceeds the supported range.`,
        { kind: 'unsupported', text: expression },
      );
    }
  }
  return validateExactInteger(result, base ** exponent);
}

function power(base: number, exponent: number): NumericResult {
  if (base === 0 && exponent < 0) {
    return failure(
      'ZERO_NEGATIVE_POWER',
      'Zero cannot be raised to a negative power.',
    );
  }
  if (base < 0 && !Number.isInteger(exponent)) {
    return failure(
      'NON_REAL_POWER',
      'A negative base raised to a non-integer power is not real.',
    );
  }
  if (
    !Object.is(base, -0) &&
    Number.isInteger(base) &&
    Number.isInteger(exponent) &&
    exponent >= 0
  ) {
    return integerPower(base, exponent);
  }
  return validateNumber(base ** exponent);
}

function squareRoot(value: number): NumericResult {
  if (value < 0) {
    return failure(
      'NEGATIVE_SQUARE_ROOT',
      'Square root of a negative number is not real.',
    );
  }
  return validateNumber(Math.sqrt(value));
}

function unaryMinus(value: number): NumericResult {
  return validateNumber(-value);
}

/** Python's one-argument round uses ties to even and returns an int. */
function roundInteger(value: number): number {
  const lower = Math.floor(value);
  const fraction = value - lower;
  const rounded =
    fraction < 0.5
      ? lower
      : fraction > 0.5
        ? lower + 1
        : lower % 2 === 0
          ? lower
          : lower + 1;
  return rounded === 0 ? 0 : rounded;
}

export type ValueRole = 'number' | 'predicate';
export type LogicalOperator = 'and' | 'or' | 'not' | 'xor';
type OperandRole = ValueRole | 'integer';
type Arity = { readonly min: number; readonly max: number | null };
type TypedEvaluation = (
  values: readonly number[],
  kinds: readonly NumericKind[],
) => NumericResult;
type Operation = (
  | {
      readonly kind: 'numeric';
      readonly operands: readonly OperandRole[];
      readonly evaluate: (...values: number[]) => NumericResult;
      readonly evaluateValues?: (values: readonly number[]) => NumericResult;
      readonly typed: TypedEvaluation;
    }
  | {
      readonly kind: 'comparison';
      readonly operands: readonly OperandRole[];
      readonly compare: (left: number, right: number) => boolean;
    }
  | { readonly kind: 'conditional'; readonly operands: readonly OperandRole[] }
  | {
      readonly kind: 'logical';
      readonly operator: LogicalOperator;
      readonly operands: readonly OperandRole[];
    }
) & { readonly arity?: Arity };

const withKind = (result: NumericResult, kind: NumericKind): NumericResult =>
  result.ok
    ? {
        ok: true,
        value: kind === 'int' && result.value === 0 ? 0 : result.value,
        numericKind: kind,
      }
    : result;
const binary = (
  exact: (a: number, b: number) => NumericResult,
  approximate: (a: number, b: number) => number,
): Operation => ({
  kind: 'numeric',
  operands: ['number', 'number'],
  evaluate: exact,
  typed: ([left, right], kinds) =>
    kinds.every((kind) => kind === 'int')
      ? withKind(exact(left, right), 'int')
      : validateNumber(approximate(left, right), 'float'),
});

const floatOperation = (
  operands: readonly OperandRole[],
  calculate: (values: readonly number[]) => number,
  arity?: Arity,
): Operation => {
  const evaluateValues = (values: readonly number[]) =>
    validateNumber(calculate(values), 'float');
  return {
    kind: 'numeric',
    operands,
    ...(arity === undefined ? {} : { arity }),
    evaluate: (...values) => evaluateValues(values),
    evaluateValues,
    typed: evaluateValues,
  };
};

function hypot(values: readonly number[]): number {
  const chunkSize = 1024;
  if (values.length <= chunkSize) return Math.hypot(...values);

  let scale = 0;
  for (const value of values) scale = Math.max(scale, Math.abs(value));
  if (scale === 0) return 0;

  // Scale once so successive chunks do not repeatedly round subnormal norms.
  // Bounded native calls also avoid the engine's call-argument limit.
  let norm = 0;
  for (let start = 0; start < values.length; start += chunkSize) {
    const chunk = values
      .slice(start, start + chunkSize)
      .map((value) => value / scale);
    norm = Math.hypot(norm, ...chunk);
  }
  return norm * scale;
}

const floatUnary = (calculate: (value: number) => number): Operation =>
  floatOperation(['number'], ([value]) => calculate(value));

const inverseUnitInterval = (
  name: string,
  calculate: (value: number) => number,
): Operation => {
  const evaluate = (value: number): NumericResult =>
    value < -1 || value > 1
      ? failure(
          'TRIG_DOMAIN_ERROR',
          `${name} requires an argument between -1 and 1.`,
        )
      : validateNumber(calculate(value), 'float');
  return {
    kind: 'numeric',
    operands: ['number'],
    evaluate,
    typed: ([value]) => evaluate(value),
  };
};
const extremum = (direction: 'min' | 'max'): Operation => {
  const evaluate = (
    values: readonly number[],
    kinds?: readonly NumericKind[],
  ): NumericResult => {
    let selected = 0;
    for (let index = 1; index < values.length; index++) {
      if (
        direction === 'min'
          ? values[index] < values[selected]
          : values[index] > values[selected]
      )
        selected = index;
    }
    return validateNumber(
      kinds?.[selected] === 'int' && values[selected] === 0
        ? 0
        : values[selected],
      kinds?.[selected],
    );
  };
  return {
    kind: 'numeric',
    operands: ['number'],
    arity: { min: 2, max: null },
    evaluate: (...values) => evaluate(values),
    typed: evaluate,
  };
};

const logarithm = (value: number, base?: number): NumericResult => {
  if (value <= 0 || (base !== undefined && base <= 0))
    return failure(
      'LOG_DOMAIN_ERROR',
      'Logarithms require a positive value and base.',
    );
  if (base === 1)
    return failure('DIVISION_BY_ZERO', 'A logarithm base cannot equal one.');
  return validateNumber(
    base === undefined ? Math.log(value) : Math.log(value) / Math.log(base),
    'float',
  );
};

const rounded = (
  values: readonly number[],
  kinds?: readonly NumericKind[],
): NumericResult => {
  if (values.length === 1)
    return validateNumber(roundInteger(values[0]), 'int');
  const [value, digits] = values;
  if (!Number.isSafeInteger(digits) || kinds?.[1] === 'float')
    return failure(
      'INVALID_INTEGER_OPERAND',
      'Rounding digits must be a safe Python integer.',
    );
  return validateNumber(roundToDigits(value, digits, kinds?.[0]), kinds?.[0]);
};

const absoluteValue = (value: number, kind?: NumericKind): NumericResult =>
  validateNumber(Math.abs(value), kind);

const floorValue = (value: number): NumericResult =>
  validateNumber(Math.floor(value) || 0, 'int');

/** Own operation roles and evaluation together; rendering also accepts non-numeric argument forms. */
const operations = new Map<string, Operation>([
  [
    'fg.abs',
    {
      kind: 'numeric',
      operands: ['number'],
      evaluate: (value) => absoluteValue(value),
      typed: ([value], kinds) => absoluteValue(value, kinds[0]),
    },
  ],
  [
    'fg.atan2',
    floatOperation(['number', 'number'], ([y, x]) => Math.atan2(y, x)),
  ],
  ['fg.add', binary(add, (a, b) => a + b)],
  ['fg.subtract', binary(subtract, (a, b) => a - b)],
  ['fg.multiply', binary(multiply, (a, b) => a * b)],
  [
    'fg.divide',
    {
      kind: 'numeric',
      operands: ['number', 'number'],
      evaluate: divide,
      typed: ([a, b]) =>
        b === 0 ? divide(a, b) : validateNumber(a / b, 'float'),
    },
  ],
  [
    'fg.pow',
    {
      kind: 'numeric',
      operands: ['number', 'number'],
      evaluate: power,
      typed: ([a, b], kinds) => {
        if ((a === 0 && b < 0) || (a < 0 && !Number.isInteger(b)))
          return power(a, b);
        return kinds.every((kind) => kind === 'int') && b >= 0
          ? withKind(power(a, b), 'int')
          : validateNumber(a ** b, 'float');
      },
    },
  ],
  [
    'fg.sqrt',
    {
      kind: 'numeric',
      operands: ['number'],
      evaluate: squareRoot,
      typed: ([a]) =>
        a < 0 ? squareRoot(a) : validateNumber(Math.sqrt(a), 'float'),
    },
  ],
  [
    'fg.uminus',
    {
      kind: 'numeric',
      operands: ['number'],
      evaluate: unaryMinus,
      typed: ([a], kinds) =>
        validateNumber(kinds[0] === 'int' && a === 0 ? 0 : -a, kinds[0]),
    },
  ],
  [
    'fg.pi',
    {
      kind: 'numeric',
      operands: [],
      evaluate: () => validateNumber(Math.PI, 'float'),
      typed: () => validateNumber(Math.PI, 'float'),
    },
  ],
  [
    'fg.ceil',
    {
      kind: 'numeric',
      operands: ['number'],
      evaluate: (a) => validateNumber(Math.ceil(a) || 0, 'int'),
      typed: ([a]) => validateNumber(Math.ceil(a) || 0, 'int'),
    },
  ],
  [
    'fg.floor',
    {
      kind: 'numeric',
      operands: ['number'],
      evaluate: floorValue,
      typed: ([value]) => floorValue(value),
    },
  ],
  [
    'fg.round',
    {
      kind: 'numeric',
      operands: ['number', 'integer'],
      arity: { min: 1, max: 2 },
      evaluate: (...values) => rounded(values),
      typed: rounded,
    },
  ],
  ['fg.exp', floatUnary(Math.exp)],
  [
    'fg.log',
    {
      kind: 'numeric',
      operands: ['number', 'number'],
      arity: { min: 1, max: 2 },
      evaluate: logarithm,
      typed: ([value, base]) => logarithm(value, base),
    },
  ],
  [
    'fg.hypot',
    floatOperation(['number'], hypot, {
      min: 0,
      max: null,
    }),
  ],
  [
    'fg.and',
    {
      kind: 'logical',
      operator: 'and',
      operands: ['predicate'],
      arity: { min: 2, max: null },
    },
  ],
  [
    'fg.or',
    {
      kind: 'logical',
      operator: 'or',
      operands: ['predicate'],
      arity: { min: 2, max: null },
    },
  ],
  ['fg.not', { kind: 'logical', operator: 'not', operands: ['predicate'] }],
  [
    'fg.xor',
    { kind: 'logical', operator: 'xor', operands: ['predicate', 'predicate'] },
  ],
  ['fg.rad', floatUnary((degrees) => degrees * (Math.PI / 180))],
  ['fg.deg', floatUnary((radians) => radians * (180 / Math.PI))],
  ['fg.sin', floatUnary(Math.sin)],
  ['fg.cos', floatUnary(Math.cos)],
  ['fg.tan', floatUnary(Math.tan)],
  ['fg.asin', inverseUnitInterval('asin', Math.asin)],
  ['fg.acos', inverseUnitInterval('acos', Math.acos)],
  ['fg.atan', floatUnary(Math.atan)],
  ['fg.sinh', floatUnary(Math.sinh)],
  ['fg.cosh', floatUnary(Math.cosh)],
  ['fg.tanh', floatUnary(Math.tanh)],
  ['fg.max', extremum('max')],
  ['fg.min', extremum('min')],
  [
    'fg.eq',
    {
      kind: 'comparison',
      operands: ['number', 'number'],
      compare: (a, b) => a === b,
    },
  ],
  [
    'fg.ne',
    {
      kind: 'comparison',
      operands: ['number', 'number'],
      compare: (a, b) => a !== b,
    },
  ],
  [
    'fg.lt',
    {
      kind: 'comparison',
      operands: ['number', 'number'],
      compare: (a, b) => a < b,
    },
  ],
  [
    'fg.le',
    {
      kind: 'comparison',
      operands: ['number', 'number'],
      compare: (a, b) => a <= b,
    },
  ],
  [
    'fg.gt',
    {
      kind: 'comparison',
      operands: ['number', 'number'],
      compare: (a, b) => a > b,
    },
  ],
  [
    'fg.ge',
    {
      kind: 'comparison',
      operands: ['number', 'number'],
      compare: (a, b) => a >= b,
    },
  ],
  [
    'fg.cnd',
    { kind: 'conditional', operands: ['predicate', 'number', 'number'] },
  ],
]);

export type ResolvedOperation =
  | { readonly ok: true; readonly operation: Operation }
  | NumericFailure;
export function resolveOperation(
  functionId: string,
  operandCount: number,
): ResolvedOperation {
  const operation = operations.get(functionId);
  if (operation === undefined)
    return failure(
      'UNSUPPORTED_FUNCTION',
      `Function ${functionId} is outside the verified numeric subset.`,
    );
  const min = operation.arity?.min ?? operation.operands.length;
  const max =
    operation.arity === undefined
      ? operation.operands.length
      : operation.arity.max;
  if (operandCount < min || (max !== null && operandCount > max))
    return failure(
      'INVALID_FUNCTION_ARITY',
      `${functionId} expects ${min}${max === min ? '' : max === null ? ' or more' : ` to ${max}`} operands, received ${operandCount}.`,
    );
  return {
    ok: true,
    operation: {
      ...operation,
      operands: Array.from(
        { length: operandCount },
        (_, index) =>
          operation.operands[index] ??
          operation.operands[operation.operands.length - 1],
      ),
    },
  };
}
export function validateOperation(
  functionId: string,
  operandCount: number,
): OperationValidationResult {
  const resolved = resolveOperation(functionId, operandCount);
  return resolved.ok ? { ok: true } : resolved;
}
export function isPredicateOperation(functionId: string): boolean {
  const operation = operations.get(functionId);
  return (
    operation !== undefined &&
    (operation.kind === 'logical' || operation.kind === 'comparison')
  );
}
export function evaluateLogical<TFailure>(
  operator: LogicalOperator,
  argumentKeys: readonly string[],
  evaluateArgument: (key: string) => boolean | TFailure,
): boolean | TFailure {
  const first = evaluateArgument(argumentKeys[0]);
  if (typeof first !== 'boolean') return first;
  switch (operator) {
    case 'not':
      return !first;
    case 'xor': {
      const second = evaluateArgument(argumentKeys[1]);
      return typeof second === 'boolean' ? first !== second : second;
    }
    case 'and':
    case 'or': {
      const shortCircuit = operator === 'or';
      if (first === shortCircuit) return first;
      for (const argument of argumentKeys.slice(1)) {
        const next = evaluateArgument(argument);
        if (typeof next !== 'boolean') return next;
        if (next === shortCircuit) return next;
      }
      return !shortCircuit;
    }
    default:
      return assertNever(operator);
  }
}
export function evaluateComparison(
  functionId: string,
  left: number,
  right: number,
): boolean | NumericFailure {
  const resolved = resolveOperation(functionId, 2);
  if (!resolved.ok || resolved.operation.kind !== 'comparison')
    return failure(
      'INVALID_CONDITIONAL',
      'A conditional test requires one numeric comparison.',
    );
  return resolved.operation.compare(left, right);
}
export function evaluateResolvedOperation(
  functionId: string,
  operation: Operation,
  operands: readonly number[],
  numericKinds?: readonly (NumericKind | undefined)[],
): NumericResult {
  for (let index = 0; index < operands.length; index++) {
    const operand = operands[index];
    const kind = numericKinds?.[index];
    const validated = validateNumber(operand, kind);
    if (!validated.ok) return validated;
    if (
      operation.operands[index] === 'integer' &&
      (!Number.isSafeInteger(operand) || kind === 'float')
    )
      return failure(
        'INVALID_INTEGER_OPERAND',
        `${functionId} operand ${index + 1} requires a safe Python integer.`,
      );
  }
  switch (operation.kind) {
    case 'comparison':
      return failure(
        'NONNUMERIC_FORMULA',
        'Comparisons require a conditional test.',
      );
    case 'logical':
    case 'conditional':
      return failure(
        'INVALID_CONDITIONAL',
        'Conditional evaluation requires a formula graph.',
      );
    case 'numeric': {
      let hasNormalizedZero = false;
      let allTyped = numericKinds !== undefined;
      for (let index = 0; index < operands.length; index++) {
        const kind = numericKinds?.[index];
        if (kind === undefined) {
          allTyped = false;
        } else if (kind === 'int' && Object.is(operands[index], -0)) {
          hasNormalizedZero = true;
        }
      }
      const normalizedOperands = hasNormalizedZero
        ? operands.map((operand, index) =>
            numericKinds?.[index] === 'int' && operand === 0 ? 0 : operand,
          )
        : operands;
      if (allTyped && numericKinds !== undefined) {
        return operation.typed(
          normalizedOperands,
          numericKinds as readonly NumericKind[],
        );
      }
      return operation.evaluateValues
        ? operation.evaluateValues(normalizedOperands)
        : operation.evaluate(...normalizedOperands);
    }
    default:
      return assertNever(operation);
  }
}
export function evaluateOperation(
  functionId: string,
  operands: readonly number[],
  numericKinds?: readonly (NumericKind | undefined)[],
): NumericResult {
  const resolved = resolveOperation(functionId, operands.length);
  if (!resolved.ok) return resolved;
  return evaluateResolvedOperation(
    functionId,
    resolved.operation,
    operands,
    numericKinds,
  );
}

export const NUMERIC_KIND_NONE = 0 as const;
export const NUMERIC_KIND_INT = 1 as const;
export const NUMERIC_KIND_FLOAT = 2 as const;
export type NumericKindCode = 0 | 1 | 2;

export const numericKindToCode = (
  kind: NumericKind | undefined,
): NumericKindCode =>
  kind === 'int'
    ? NUMERIC_KIND_INT
    : kind === 'float'
      ? NUMERIC_KIND_FLOAT
      : NUMERIC_KIND_NONE;

export const codeToNumericKind = (
  code: number,
): NumericKind | undefined =>
  code === NUMERIC_KIND_INT
    ? 'int'
    : code === NUMERIC_KIND_FLOAT
      ? 'float'
      : undefined;

export const COMPARISON_PURPOSE_EXACT_COPY = 0 as const;
export const COMPARISON_PURPOSE_FORMULA = 1 as const;
export const COMPARISON_PURPOSE_REFERENCE = 2 as const;
export type ComparisonPurposeCode = 0 | 1 | 2;

/**
 * Zero-allocation fast-path numerical agreement predicate under `scale-aware-typed-v1`.
 * Matches `hasCapturedKindMismatch` + `compareNumbers` identically for finite inputs;
 * returns `false` on any mismatch or non-finite value so callers can build full
 * diagnostics with `compareNumbers` only on failure.
 */
export function numbersMatchFast(
  actual: number,
  expected: number,
  purpose: ComparisonPurposeCode,
  actualKind: number,
  expectedKind: number,
  additiveScale: number,
  tolerance?: ReferenceTolerance,
): boolean {
  if (!Number.isFinite(actual) || !Number.isFinite(expected)) {
    return false;
  }
  if (
    purpose !== COMPARISON_PURPOSE_REFERENCE &&
    actualKind !== NUMERIC_KIND_NONE &&
    expectedKind !== NUMERIC_KIND_NONE &&
    actualKind !== expectedKind
  ) {
    return false;
  }
  const bothInt =
    actualKind === NUMERIC_KIND_INT && expectedKind === NUMERIC_KIND_INT;
  if (
    purpose === COMPARISON_PURPOSE_REFERENCE &&
    tolerance !== undefined &&
    !bothInt
  ) {
    return compareNumbers(actual, expected, {
      purpose: 'reference-agreement',
      actualKind: codeToNumericKind(actualKind),
      expectedKind: codeToNumericKind(expectedKind),
      tolerance,
    }).matches;
  }
  if (actual === expected) {
    return true;
  }
  if (purpose === COMPARISON_PURPOSE_EXACT_COPY || bothInt) {
    return false;
  }
  const absActual = Math.abs(actual);
  const absExpected = Math.abs(expected);
  const magnitude = Math.max(absActual, absExpected);
  const scale =
    purpose === COMPARISON_PURPOSE_FORMULA &&
    additiveScale < Number.POSITIVE_INFINITY &&
    additiveScale > magnitude
      ? additiveScale
      : magnitude;
  const diff = Math.abs(actual - expected);
  return Number.isFinite(diff) && diff <= DEFAULT_RELATIVE_TOLERANCE * scale;
}

export interface CompareNumbersOptions {
  readonly purpose?: ComparisonPurpose;
  readonly actualKind?: NumericKind;
  readonly expectedKind?: NumericKind;
  readonly additiveScale?: number;
  readonly tolerance?: ReferenceTolerance;
}

export interface CompareNumbersResult {
  readonly matches: boolean;
  readonly comparison: ScaleAwareComparison;
}

/**
 * Compares two numbers under `scale-aware-typed-v1`.
 * Assumes callers pass pre-validated finite binary64 values and
 * `ReferenceToleranceSchema`-valid tolerances; invalid or non-finite inputs
 * return `matches: false`.
 */
export function compareNumbers(
  actual: number,
  expected: number,
  options: CompareNumbersOptions = {},
): CompareNumbersResult {
  const purpose: ComparisonPurpose = options.purpose ?? 'formula-evaluation';
  const bothInt =
    options.actualKind === 'int' && options.expectedKind === 'int';
  const referenceTolerance =
    purpose === 'reference-agreement' ? options.tolerance : undefined;
  const actualKind = options.actualKind;
  const expectedKind = options.expectedKind;

  const buildResult = ({
    matches,
    rule,
    absoluteError,
    absoluteTolerance = 0,
    relativeTolerance,
    scale,
    effectiveTolerance,
  }: {
    readonly matches: boolean;
    readonly rule: ComparisonRule;
    readonly absoluteError: number | 'overflow';
    readonly absoluteTolerance?: number;
    readonly relativeTolerance: number;
    readonly scale: number;
    readonly effectiveTolerance: number | 'overflow';
  }): CompareNumbersResult => {
    const comparison: {
      policy: typeof NUMERIC_POLICY_ID;
      purpose: ComparisonPurpose;
      rule: ComparisonRule;
      actual: number;
      expected: number;
      actualKind?: NumericKind;
      expectedKind?: NumericKind;
      absoluteError: number | 'overflow';
      absoluteTolerance: number;
      relativeTolerance: number;
      scale: number;
      effectiveTolerance: number | 'overflow';
    } = {
      policy: NUMERIC_POLICY_ID,
      purpose,
      rule,
      actual,
      expected,
      absoluteError,
      absoluteTolerance,
      relativeTolerance,
      scale,
      effectiveTolerance,
    };
    if (actualKind !== undefined) comparison.actualKind = actualKind;
    if (expectedKind !== undefined) comparison.expectedKind = expectedKind;
    return { matches, comparison };
  };

  const baseRule = (): ComparisonRule =>
    purpose === 'exact-copy'
      ? 'exact-copy'
      : bothInt
        ? 'exact-integer'
        : referenceTolerance !== undefined
          ? 'explicit-reference-tolerance'
          : 'relative-float';

  if (!Number.isFinite(actual) || !Number.isFinite(expected)) {
    const rule = baseRule();
    return buildResult({
      matches: false,
      rule,
      absoluteError: 'overflow',
      relativeTolerance:
        rule === 'relative-float' ? DEFAULT_RELATIVE_TOLERANCE : 0,
      scale: 0,
      effectiveTolerance: 0,
    });
  }

  const magnitude = normalizeZero(
    Math.max(Math.abs(actual), Math.abs(expected)),
  );
  const additiveScale = options.additiveScale;
  let rule = baseRule();
  let absoluteTolerance = 0;
  let relativeTolerance = 0;
  let scale = magnitude;

  if (rule === 'explicit-reference-tolerance') {
    if (
      referenceTolerance === null ||
      typeof referenceTolerance !== 'object'
    ) {
      return buildResult({
        matches: false,
        rule,
        absoluteError: derivedAbsoluteError(actual, expected),
        relativeTolerance: 0,
        scale: magnitude,
        effectiveTolerance: 0,
      });
    }
    const hasAbsolute = referenceTolerance.absolute !== undefined;
    const hasRelative = referenceTolerance.relative !== undefined;
    const rawAbsolute = hasAbsolute ? referenceTolerance.absolute : 0;
    const rawRelative = hasRelative ? referenceTolerance.relative : 0;
    if (
      (!hasAbsolute && !hasRelative) ||
      typeof rawAbsolute !== 'number' ||
      !Number.isFinite(rawAbsolute) ||
      rawAbsolute < 0 ||
      typeof rawRelative !== 'number' ||
      !Number.isFinite(rawRelative) ||
      rawRelative < 0
    ) {
      return buildResult({
        matches: false,
        rule,
        absoluteError: derivedAbsoluteError(actual, expected),
        relativeTolerance: 0,
        scale: magnitude,
        effectiveTolerance: 0,
      });
    }
    absoluteTolerance = normalizeZero(rawAbsolute);
    relativeTolerance = normalizeZero(rawRelative);
  } else if (rule === 'relative-float') {
    relativeTolerance = DEFAULT_RELATIVE_TOLERANCE;
    if (
      purpose === 'formula-evaluation' &&
      additiveScale !== undefined &&
      Number.isFinite(additiveScale) &&
      additiveScale > magnitude
    ) {
      rule = 'additive-scale';
      scale = normalizeZero(additiveScale);
    }
  }

  const absoluteError = derivedAbsoluteError(actual, expected);
  const effectiveTolerance = derivedEffectiveTolerance(
    absoluteTolerance,
    relativeTolerance,
    scale,
  );

  let matches: boolean;
  if (actual === expected) {
    matches = true;
  } else if (absoluteTolerance === 0 && relativeTolerance === 0) {
    matches = false;
  } else if (effectiveTolerance === 'overflow') {
    // relativeTolerance * scale overflowed, so relativeTolerance > 1 and
    // exceeds any finite absoluteTolerance; halve both sides.
    matches =
      relativeTolerance >= 2
        ? true
        : Math.abs(actual * 0.5 - expected * 0.5) <=
          relativeTolerance * 0.5 * scale;
  } else if (absoluteError === 'overflow') {
    matches = false;
  } else {
    matches = absoluteError <= effectiveTolerance;
  }

  return buildResult({
    matches,
    rule,
    absoluteError,
    absoluteTolerance,
    relativeTolerance,
    scale,
    effectiveTolerance,
  });
}

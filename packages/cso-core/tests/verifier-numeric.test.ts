import { describe, expect, it } from 'vitest';
import {
  ComparisonSchema,
  NUMERIC_POLICY_ID,
} from '../src/contracts/common.ts';
import type { ReferenceTolerance } from '../src/contracts/reference.ts';
import { computeAdditiveScale } from '../src/verification/evaluate.ts';
import {
  compareNumbers,
  evaluateOperation,
  resolveOperation,
  validateNumber,
} from '../src/verification/numeric.ts';

describe('numeric verification', () => {
  it('accepts finite floats without coercion and bounds exact integers', () => {
    expect(validateNumber(1e25, 'float')).toMatchObject({
      ok: true,
      value: 1e25,
      numericKind: 'float',
    });
    expect(validateNumber(Number.MAX_SAFE_INTEGER, 'int')).toMatchObject({
      ok: true,
    });
    expect(validateNumber(1e25, 'int')).toMatchObject({
      ok: false,
      code: 'UNSUPPORTED_NUMERIC_RANGE',
    });
    expect(validateNumber(1.5, 'int')).toMatchObject({
      ok: false,
      code: 'NUMERIC_KIND_MISMATCH',
    });
    expect(validateNumber(Infinity)).toMatchObject({
      ok: false,
      code: 'NON_FINITE_NUMBER',
    });
    expect(validateNumber(NaN)).toMatchObject({
      ok: false,
      code: 'NON_FINITE_NUMBER',
    });
  });

  it.each([
    ['fg.add', [2.5, 4], 6.5],
    ['fg.subtract', [2.5, 4], -1.5],
    ['fg.multiply', [-3, 2.5], -7.5],
    ['fg.divide', [7.5, 2.5], 3],
    ['fg.pow', [-8, 3], -512],
    ['fg.sqrt', [81], 9],
    ['fg.uminus', [2.5], -2.5],
  ] satisfies [string, number[], number][])(
    '%s evaluates ordinary real arithmetic',
    (id, values, value) => {
      expect(evaluateOperation(id, values)).toEqual({ ok: true, value });
    },
  );

  // One characteristic result per call. The integration suite proves Python
  // capture, verification, MathML and export are wired to these operations.
  it.each([
    ['fg.abs', [-3.5], 3.5, 'float'],
    ['fg.ceil', [1.2], 2, 'int'],
    ['fg.floor', [-1.2], -2, 'int'],
    ['fg.round', [2.5], 2, 'int'],
    ['fg.min', [2, -3, 5], -3, 'float'],
    ['fg.max', [2, -3, 5], 5, 'float'],
    ['fg.exp', [0], 1, 'float'],
    ['fg.log', [8, 2], 3, 'float'],
    ['fg.rad', [180], Math.PI, 'float'],
    ['fg.deg', [Math.PI], 180, 'float'],
    ['fg.sin', [Math.PI / 6], 0.5, 'float'],
    ['fg.cos', [Math.PI / 3], 0.5, 'float'],
    ['fg.tan', [Math.PI / 4], 1, 'float'],
    ['fg.asin', [0.5], Math.PI / 6, 'float'],
    ['fg.acos', [0.5], Math.PI / 3, 'float'],
    ['fg.atan', [1], Math.PI / 4, 'float'],
    ['fg.atan2', [1, -1], (3 * Math.PI) / 4, 'float'],
    ['fg.hypot', [2, 3, 6], 7, 'float'],
    ['fg.sinh', [Math.LN2], 0.75, 'float'],
    ['fg.cosh', [Math.LN2], 1.25, 'float'],
    ['fg.tanh', [Math.LN2], 0.6, 'float'],
    ['fg.pi', [], Math.PI, 'float'],
  ] satisfies [string, number[], number, 'int' | 'float'][])(
    '%s returns the expected value and numeric kind',
    (id, values, expected, numericKind) => {
      const result = evaluateOperation(
        id,
        values,
        values.map(() => 'float'),
      );
      expect(result).toMatchObject({ ok: true, numericKind });
      if (result.ok) expect(result.value).toBeCloseTo(expected, 14);
    },
  );

  it('preserves float signed zero and normalizes explicitly integer zero', () => {
    expect(evaluateOperation('fg.multiply', [0, -1], ['int', 'int'])).toEqual({
      ok: true,
      value: 0,
      numericKind: 'int',
    });
    expect(evaluateOperation('fg.multiply', [0, -1], ['float', 'int'])).toEqual(
      {
        ok: true,
        value: -0,
        numericKind: 'float',
      },
    );
    expect(evaluateOperation('fg.atan2', [-0, -0], ['float', 'float'])).toEqual(
      {
        ok: true,
        value: -Math.PI,
        numericKind: 'float',
      },
    );
    expect(evaluateOperation('fg.atan2', [-0, -0], ['int', 'int'])).toEqual({
      ok: true,
      value: 0,
      numericKind: 'float',
    });
  });

  it('preserves the first equal extremum and its numeric kind', () => {
    expect(
      evaluateOperation('fg.min', [0, -0, 1], ['int', 'float', 'int']),
    ).toEqual({
      ok: true,
      value: 0,
      numericKind: 'int',
    });
    expect(
      evaluateOperation('fg.max', [-0, 0, -1], ['float', 'int', 'int']),
    ).toEqual({
      ok: true,
      value: -0,
      numericKind: 'float',
    });
    expect(
      evaluateOperation('fg.max', [0, 1, NaN], ['int', 'int', 'float']),
    ).toMatchObject({
      ok: false,
      code: 'NON_FINITE_NUMBER',
    });
  });

  it.each([
    [2.675, 2, 'float', 2.67],
    [-0.1, 0, 'float', -0],
    [250, -2, 'int', 200],
  ] satisfies [number, number, 'int' | 'float', number][])(
    'round(%s, %s) follows Python rounding and preserves the result kind',
    (value, digits, numericKind, expected) => {
      expect(
        evaluateOperation('fg.round', [value, digits], [numericKind, 'int']),
      ).toEqual({
        ok: true,
        value: expected,
        numericKind,
      });
    },
  );

  it('keeps hypot stable where squaring would overflow or underflow', () => {
    expect(
      evaluateOperation('fg.hypot', [3e154, 4e154], ['float', 'float']),
    ).toEqual({
      ok: true,
      value: 5e154,
      numericKind: 'float',
    });
    expect(
      evaluateOperation('fg.hypot', [3e-200, 4e-200], ['float', 'float']),
    ).toEqual({
      ok: true,
      value: 5e-200,
      numericKind: 'float',
    });
  });

  it('allows large float intermediates but rejects unsafe integer intermediates', () => {
    expect(
      evaluateOperation('fg.multiply', [1e20, 1e5], ['float', 'int']),
    ).toEqual({
      ok: true,
      value: 1e25,
      numericKind: 'float',
    });
    expect(
      evaluateOperation(
        'fg.multiply',
        [Number.MAX_SAFE_INTEGER, 2],
        ['int', 'int'],
      ),
    ).toMatchObject({
      ok: false,
      code: 'UNSUPPORTED_NUMERIC_RANGE',
    });
    expect(evaluateOperation('fg.multiply', [1e20, 1e5])).toMatchObject({
      ok: false,
      code: 'UNSUPPORTED_NUMERIC_RANGE',
    });
    expect(evaluateOperation('fg.divide', [6, 2], ['int', 'int'])).toEqual({
      ok: true,
      value: 3,
      numericKind: 'float',
    });
  });

  it.each([
    ['fg.unknown', [Infinity], 'UNSUPPORTED_FUNCTION'],
    ['fg.add', [Infinity], 'INVALID_FUNCTION_ARITY'],
    ['fg.divide', [7, 0], 'DIVISION_BY_ZERO'],
    ['fg.sqrt', [-1], 'NEGATIVE_SQUARE_ROOT'],
    ['fg.pow', [-8, 1 / 3], 'NON_REAL_POWER'],
    ['fg.pow', [0, -1], 'ZERO_NEGATIVE_POWER'],
    ['fg.log', [0], 'LOG_DOMAIN_ERROR'],
    ['fg.asin', [1.0000000000000002], 'TRIG_DOMAIN_ERROR'],
    ['fg.exp', [1000], 'NON_FINITE_NUMBER'],
    ['fg.round', [1, 2], 'INVALID_INTEGER_OPERAND'],
    ['fg.floor', [1e20], 'UNSUPPORTED_NUMERIC_RANGE'],
  ] satisfies [string, number[], string][])(
    '%s rejects invalid arithmetic with %s operands',
    (id, values, code) => {
      expect(
        evaluateOperation(
          id,
          values,
          values.map(() => 'float'),
        ),
      ).toMatchObject({ ok: false, code });
    },
  );
});

describe('numeric comparison evidence', () => {
  it('rejects tiny-scale divergence and uses pure relative tolerance when no additive scale applies', () => {
    expect(compareNumbers(0, 1e-34).matches).toBe(false);
    expect(compareNumbers(0, 1e-9).matches).toBe(false);
    expect(compareNumbers(0, Number.MIN_VALUE).matches).toBe(false);
    expect(compareNumbers(Number.MIN_VALUE, Number.MIN_VALUE).matches).toBe(
      true,
    );
    expect(compareNumbers(4e-10, -4e-10).matches).toBe(false);
    expect(compareNumbers(1e-10, 5e-10).matches).toBe(false);
    expect(compareNumbers(1, 1 + 9.99e-10).matches).toBe(false);
    expect(compareNumbers(1, 1 + 5e-13).matches).toBe(true);
    expect(
      compareNumbers(5_000_000_000_004, 5_000_000_000_000, {
        actualKind: 'float',
        expectedKind: 'float',
      }).matches,
    ).toBe(true);
    expect(
      compareNumbers(5_000_000_000_006, 5_000_000_000_000, {
        actualKind: 'float',
        expectedKind: 'float',
      }).matches,
    ).toBe(false);
  });

  it('enforces exact equality for typed integer pairs and exact-copy while keeping mixed int/float numeric', () => {
    const intDiff = compareNumbers(1_000_000_000_001, 1_000_000_000_000, {
      actualKind: 'int',
      expectedKind: 'int',
    });
    expect(intDiff.matches).toBe(false);
    expect(intDiff.comparison).toMatchObject({
      rule: 'exact-integer',
      absoluteTolerance: 0,
      relativeTolerance: 0,
      effectiveTolerance: 0,
      absoluteError: 1,
    });
    expect(
      compareNumbers(9_007_199_254_740_991, 9_007_199_254_731_984, {
        actualKind: 'int',
        expectedKind: 'int',
      }).matches,
    ).toBe(false);
    expect(
      compareNumbers(6, 6.0, {
        actualKind: 'int',
        expectedKind: 'float',
      }).matches,
    ).toBe(true);
    const mixedUnequal = compareNumbers(1_000_000_000_001, 1_000_000_000_000.0, {
      actualKind: 'int',
      expectedKind: 'float',
    });
    expect(mixedUnequal.matches).toBe(true);
    expect(mixedUnequal.comparison.rule).toBe('relative-float');
    const copyDiff = compareNumbers(1.0, 1.0 + 1e-15, {
      purpose: 'exact-copy',
      actualKind: 'float',
      expectedKind: 'float',
      additiveScale: 100,
    });
    expect(copyDiff.matches).toBe(false);
    expect(copyDiff.comparison.rule).toBe('exact-copy');
  });

  it('matches signed zero in numeric comparisons and guards non-finite inputs', () => {
    expect(compareNumbers(0, -0).matches).toBe(true);
    expect(compareNumbers(0, -0, { purpose: 'exact-copy' }).matches).toBe(true);
    const bothNegZero = compareNumbers(-0, -0);
    expect(bothNegZero.matches).toBe(true);
    expect(Object.is(bothNegZero.comparison.scale, 0)).toBe(true);
    expect(Object.is(bothNegZero.comparison.absoluteError, 0)).toBe(true);
    expect(Object.is(bothNegZero.comparison.effectiveTolerance, 0)).toBe(true);
    expect(compareNumbers(Infinity, -Infinity).matches).toBe(false);
    expect(compareNumbers(-Infinity, Infinity).matches).toBe(false);
    expect(compareNumbers(Infinity, 1).matches).toBe(false);
    expect(compareNumbers(Infinity, Infinity).matches).toBe(false);
    expect(compareNumbers(NaN, NaN).matches).toBe(false);
  });

  it('applies additive operand scale only for formula-evaluation float cancellation', () => {
    const cancelled = compareNumbers(0, -1.1102230246251565e-16, {
      purpose: 'formula-evaluation',
      actualKind: 'float',
      expectedKind: 'float',
      additiveScale: 0.9950041652780258,
    });
    expect(cancelled.matches).toBe(true);
    expect(cancelled.comparison).toMatchObject({
      rule: 'additive-scale',
      scale: 0.9950041652780258,
      effectiveTolerance: 0.9950041652780258 * 1e-12,
    });
    const ignoredOnReference = compareNumbers(0, -1.1102230246251565e-16, {
      purpose: 'reference-agreement',
      actualKind: 'float',
      expectedKind: 'float',
      additiveScale: 0.9950041652780258,
    });
    expect(ignoredOnReference.matches).toBe(false);
    expect(ignoredOnReference.comparison.rule).toBe('relative-float');
    const ignoredWhenNonFinite = compareNumbers(0, 1e-34, {
      purpose: 'formula-evaluation',
      additiveScale: Number.POSITIVE_INFINITY,
    });
    expect(ignoredWhenNonFinite.matches).toBe(false);
    expect(ignoredWhenNonFinite.comparison.rule).toBe('relative-float');
  });

  it('propagates additive scale across computed operations while keeping exact subtraction tight', () => {
    expect(
      computeAdditiveScale('fg.subtract', [1e20, 1e20], [undefined, undefined], [true, true], 0, 'float'),
    ).toBeUndefined();
    expect(
      computeAdditiveScale('fg.subtract', [1e20, 1e20], [undefined, undefined], [false, true], 0, 'float'),
    ).toBe(1e20);
    expect(
      computeAdditiveScale('fg.add', [1e10, -1e10 + 1e-6], [undefined, undefined], [false, true], 1e-6, 'float'),
    ).toBe(1e10);
    expect(
      computeAdditiveScale('fg.subtract', [1e20, 1e20], [undefined, undefined], [false, false], 0, 'int'),
    ).toBeUndefined();
    expect(
      computeAdditiveScale('fg.uminus', [-1e-16], [1], [false], 1e-16, 'float'),
    ).toBe(1);
    expect(
      computeAdditiveScale('fg.abs', [-1e-16], [1], [false], 1e-16, 'float'),
    ).toBe(1);
    expect(
      computeAdditiveScale('fg.divide', [1e-16, 2], [1e10, undefined], [false, true], 5e-17, 'float'),
    ).toBe(5e9);
    expect(
      computeAdditiveScale('fg.divide', [1, 1e-16], [undefined, 1e10], [true, false], 1e16, 'float'),
    ).toBeUndefined();
    const forward = computeAdditiveScale(
      'fg.multiply',
      [0, 0],
      [1e-315, 1e300],
      [false, false],
      0,
      'float',
    );
    const reversed = computeAdditiveScale(
      'fg.multiply',
      [0, 0],
      [1e300, 1e-315],
      [false, false],
      0,
      'float',
    );
    expect(forward).toBe(reversed);
    expect(forward).toBe(1e-12 * 1e300 * 1e-315);
    expect(
      computeAdditiveScale('fg.multiply', [0, 1], [1e200, 1e200], [false, false], 0, 'float'),
    ).toBe(1e200);
    expect(
      computeAdditiveScale('fg.multiply', [0, 2], [1e308, 1], [false, false], 0, 'float'),
    ).toBeUndefined();
    expect(
      computeAdditiveScale('fg.multiply', [0, 0], [-5, -10], [false, false], 0, 'float'),
    ).toBeUndefined();
    expect(
      computeAdditiveScale('fg.multiply', [0, 10], [1e308, undefined], [false, true], 0, 'float'),
    ).toBeUndefined();
    expect(
      computeAdditiveScale('fg.divide', [0, 0.5], [1e308, undefined], [false, true], 0, 'float'),
    ).toBeUndefined();
    expect(
      computeAdditiveScale('fg.max', [0, -1e-16], [undefined, 1], [true, false], 0, 'float'),
    ).toBe(1);
    expect(
      computeAdditiveScale('fg.max', [10, -1e-16], [undefined, 1], [true, false], 10, 'float'),
    ).toBeUndefined();
    expect(
      computeAdditiveScale('fg.min', [0, 1e-16], [undefined, 2], [true, false], 0, 'float'),
    ).toBe(2);
  });

  it('retains actual and expected values and produces serializable overflow evidence', () => {
    const ordinary = compareNumbers(999, 8);
    expect(ordinary).toMatchObject({
      matches: false,
      comparison: {
        policy: NUMERIC_POLICY_ID,
        purpose: 'formula-evaluation',
        rule: 'relative-float',
        actual: 999,
        expected: 8,
        absoluteError: 991,
        absoluteTolerance: 0,
        relativeTolerance: 1e-12,
        scale: 999,
        effectiveTolerance: 999 * 1e-12,
      },
    });
    expect(ComparisonSchema.parse(ordinary.comparison)).toEqual(
      ordinary.comparison,
    );
    const extreme = compareNumbers(Number.MAX_VALUE, -Number.MAX_VALUE);
    expect(extreme.matches).toBe(false);
    expect(extreme.comparison.absoluteError).toBe('overflow');
    expect(
      ComparisonSchema.parse(JSON.parse(JSON.stringify(extreme.comparison))),
    ).toEqual(extreme.comparison);
  });

  it('applies explicit reference tolerances with overflow-safe checks while keeping int pairs exact', () => {
    const absOnly = compareNumbers(0, 5e-18, {
      purpose: 'reference-agreement',
      actualKind: 'float',
      expectedKind: 'float',
      tolerance: { absolute: 1e-17 },
    });
    expect(absOnly.matches).toBe(true);
    expect(absOnly.comparison).toMatchObject({
      rule: 'explicit-reference-tolerance',
      absoluteTolerance: 1e-17,
      relativeTolerance: 0,
      effectiveTolerance: 1e-17,
    });
    expect(
      compareNumbers(100, 100 + 1e-11, {
        purpose: 'reference-agreement',
        tolerance: { absolute: 1e-12 },
      }).matches,
    ).toBe(false);
    expect(
      compareNumbers(100, 100.005, {
        purpose: 'reference-agreement',
        tolerance: { relative: 1e-4 },
      }).matches,
    ).toBe(true);
    const ignoredOnFormula = compareNumbers(0, 5e-18, {
      purpose: 'formula-evaluation',
      tolerance: { absolute: 1e-17 },
    });
    expect(ignoredOnFormula.matches).toBe(false);
    expect(ignoredOnFormula.comparison.rule).toBe('relative-float');
    const intPair = compareNumbers(10, 11, {
      purpose: 'reference-agreement',
      actualKind: 'int',
      expectedKind: 'int',
      tolerance: { absolute: 5 },
    });
    expect(intPair.matches).toBe(false);
    expect(intPair.comparison.rule).toBe('exact-integer');
    const exactFloatZero = compareNumbers(1.0, 1.0 + Number.EPSILON, {
      purpose: 'reference-agreement',
      actualKind: 'float',
      expectedKind: 'float',
      tolerance: { absolute: 0 },
    });
    expect(exactFloatZero.matches).toBe(false);
    expect(
      compareNumbers(Number.MAX_VALUE, -Number.MAX_VALUE, {
        purpose: 'reference-agreement',
        tolerance: { relative: 1.5 },
      }).matches,
    ).toBe(false);
    const overflowHalvedPass = compareNumbers(Number.MAX_VALUE, 0, {
      purpose: 'reference-agreement',
      tolerance: { relative: 1.5 },
    });
    expect(overflowHalvedPass.matches).toBe(true);
    expect(overflowHalvedPass.comparison.effectiveTolerance).toBe('overflow');
    expect(
      ComparisonSchema.parse(
        JSON.parse(JSON.stringify(overflowHalvedPass.comparison)),
      ),
    ).toEqual(overflowHalvedPass.comparison);
    const overflowPass = compareNumbers(Number.MAX_VALUE, -Number.MAX_VALUE, {
      purpose: 'reference-agreement',
      tolerance: { relative: 2 },
    });
    expect(overflowPass.matches).toBe(true);
    expect(overflowPass.comparison.effectiveTolerance).toBe('overflow');
    expect(
      ComparisonSchema.parse(JSON.parse(JSON.stringify(overflowPass.comparison))),
    ).toEqual(overflowPass.comparison);
    const combined = compareNumbers(100, 100.05, {
      purpose: 'reference-agreement',
      tolerance: { absolute: 0.01, relative: 1e-3 },
    });
    expect(combined.matches).toBe(true);
    expect(combined.comparison.effectiveTolerance).toBe(100.05 * 1e-3);
    const ignoredOnExactCopy = compareNumbers(1.0, 1.0 + Number.EPSILON, {
      purpose: 'exact-copy',
      tolerance: { absolute: 10 },
    });
    expect(ignoredOnExactCopy.matches).toBe(false);
    expect(ignoredOnExactCopy.comparison.rule).toBe('exact-copy');
    const negZeroNormalized = compareNumbers(1, 1, {
      purpose: 'reference-agreement',
      tolerance: { absolute: -0, relative: -0 },
    });
    expect(negZeroNormalized.matches).toBe(true);
    expect(Object.is(negZeroNormalized.comparison.absoluteTolerance, 0)).toBe(
      true,
    );
    expect(Object.is(negZeroNormalized.comparison.relativeTolerance, 0)).toBe(
      true,
    );
    for (const invalidTolerance of [
      { absolute: Number.POSITIVE_INFINITY },
      { relative: -1 },
      { absolute: Number.NaN },
      {} as ReferenceTolerance,
      null as unknown as ReferenceTolerance,
      false as unknown as ReferenceTolerance,
      { absolute: null } as unknown as ReferenceTolerance,
      { absolute: null, relative: 0.1 } as unknown as ReferenceTolerance,
    ]) {
      expect(
        compareNumbers(1, 1, {
          purpose: 'reference-agreement',
          tolerance: invalidTolerance,
        }).matches,
      ).toBe(false);
    }
    const nonFiniteWithTol = compareNumbers(Number.POSITIVE_INFINITY, 1, {
      purpose: 'reference-agreement',
      tolerance: { absolute: 1 },
    });
    expect(nonFiniteWithTol.matches).toBe(false);
    expect(nonFiniteWithTol.comparison.rule).toBe(
      'explicit-reference-tolerance',
    );
  });
});

it.each([
  ['fg.not', 1, ['predicate']],
  ['fg.xor', 2, ['predicate', 'predicate']],
] satisfies [string, number, string[]][])(
  '%s declares Boolean roles and rejects wrong arity or numeric evaluation',
  (id, count, operands) => {
    expect(resolveOperation(id, count)).toMatchObject({
      ok: true,
      operation: { kind: 'logical', operands },
    });
    for (const invalid of [count - 1, count + 1])
      expect(resolveOperation(id, invalid)).toMatchObject({
        ok: false,
        code: 'INVALID_FUNCTION_ARITY',
      });
    expect(evaluateOperation(id, Array(count).fill(1))).toMatchObject({
      ok: false,
      code: 'INVALID_CONDITIONAL',
    });
  },
);

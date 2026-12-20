import { z } from 'zod';
import {
  NonemptyStringSchema,
  PythonIdentifierSchema,
  normalizeZero,
} from './common.ts';
import {
  type NumericKind,
  NumericKindSchema,
  contractNumericValueIssue,
} from './numbers.ts';

export const InputChoiceSchema = z.strictObject({
  value: z.number(),
  label: NonemptyStringSchema.optional(),
});

export type InputChoice = z.infer<typeof InputChoiceSchema>;

const NonblankStringSchema = z.string().refine((s) => s.trim().length > 0, {
  message: 'Must be a non-empty string',
});

export const InputBoundsSchema = z
  .strictObject({
    gt: z.number().optional(),
    ge: z.number().optional(),
    lt: z.number().optional(),
    le: z.number().optional(),
    reason: NonblankStringSchema.optional(),
  })
  .refine(
    (b) =>
      b.gt !== undefined ||
      b.ge !== undefined ||
      b.lt !== undefined ||
      b.le !== undefined,
    {
      message: 'Bounds must specify at least one of gt, ge, lt, or le',
      params: { diagnosticCode: 'INVALID_BOUNDS' },
    },
  );

export type InputBounds = z.infer<typeof InputBoundsSchema>;

export function addInputBoundsIssues(
  bounds: InputBounds,
  numericType: NumericKind | undefined,
  ctx: z.RefinementCtx,
  basePath: readonly (string | number)[] = ['bounds'],
): boolean {
  let valid = true;
  if (bounds.gt !== undefined && bounds.ge !== undefined) {
    valid = false;
    ctx.addIssue({
      code: 'custom',
      path: [...basePath],
      message: 'Bounds cannot specify both gt and ge',
      params: { diagnosticCode: 'INVALID_BOUNDS' },
    });
  }
  if (bounds.lt !== undefined && bounds.le !== undefined) {
    valid = false;
    ctx.addIssue({
      code: 'custom',
      path: [...basePath],
      message: 'Bounds cannot specify both lt and le',
      params: { diagnosticCode: 'INVALID_BOUNDS' },
    });
  }
  const numericKind: NumericKind = numericType ?? 'float';
  for (const key of ['gt', 'ge', 'lt', 'le'] as const) {
    const value = bounds[key];
    if (value === undefined) continue;
    const issue = contractNumericValueIssue({ value, numericKind });
    if (issue) {
      valid = false;
      ctx.addIssue({
        code: 'custom',
        path: [...basePath, key],
        message: issue.message,
        params: { diagnosticCode: issue.code },
      });
    }
  }
  const lo = bounds.gt ?? bounds.ge;
  const hi = bounds.lt ?? bounds.le;
  if (valid && lo !== undefined && hi !== undefined) {
    const loInc = bounds.ge !== undefined;
    const hiInc = bounds.le !== undefined;
    if (lo > hi) {
      valid = false;
      ctx.addIssue({
        code: 'custom',
        path: [...basePath],
        message: 'Lower bound must be less than upper bound',
        params: { diagnosticCode: 'INVALID_BOUNDS' },
      });
    } else if (lo === hi) {
      valid = false;
      ctx.addIssue({
        code: 'custom',
        path: [...basePath],
        message: 'Lower and upper bounds must not be equal',
        params: { diagnosticCode: 'INVALID_BOUNDS' },
      });
    } else if (numericType === 'int') {
      const minInt = loInc ? lo : lo + 1;
      const maxInt = hiInc ? hi : hi - 1;
      if (minInt > maxInt) {
        valid = false;
        ctx.addIssue({
          code: 'custom',
          path: [...basePath],
          message: 'Integer bounds contain no valid integer',
          params: { diagnosticCode: 'INVALID_BOUNDS' },
        });
      }
    }
  }
  return valid;
}

export const matchesInputBounds = (
  value: number,
  bounds: InputBounds,
): boolean =>
  (bounds.gt === undefined || value > bounds.gt) &&
  (bounds.ge === undefined || value >= bounds.ge) &&
  (bounds.lt === undefined || value < bounds.lt) &&
  (bounds.le === undefined || value <= bounds.le);

const normalizedBound = (value: number | undefined): number | undefined =>
  value === undefined ? undefined : normalizeZero(value);

export const boundsEqual = (
  a: InputBounds | undefined,
  b: InputBounds | undefined,
): boolean => {
  if (a === undefined || b === undefined) return a === b;
  return (
    Object.is(normalizedBound(a.gt), normalizedBound(b.gt)) &&
    Object.is(normalizedBound(a.ge), normalizedBound(b.ge)) &&
    Object.is(normalizedBound(a.lt), normalizedBound(b.lt)) &&
    Object.is(normalizedBound(a.le), normalizedBound(b.le)) &&
    a.reason === b.reason
  );
};

export const boundsImplies = (
  parent: InputBounds | undefined,
  child: InputBounds,
): boolean => {
  const cLo = child.gt ?? child.ge;
  if (cLo !== undefined) {
    const pLo = parent?.gt ?? parent?.ge;
    if (pLo === undefined) return false;
    const cLoInc = child.ge !== undefined;
    const pLoInc = parent?.ge !== undefined;
    if (!(pLo > cLo || (pLo === cLo && (!pLoInc || cLoInc)))) return false;
  }
  const cHi = child.lt ?? child.le;
  if (cHi !== undefined) {
    const pHi = parent?.lt ?? parent?.le;
    if (pHi === undefined) return false;
    const cHiInc = child.le !== undefined;
    const pHiInc = parent?.le !== undefined;
    if (!(pHi < cHi || (pHi === cHi && (!pHiInc || cHiInc)))) return false;
  }
  return true;
};

export const formatBoundValue = (value: number): string =>
  Object.is(value, -0) ? '0' : String(value);

export const formatInputBounds = (
  bounds: InputBounds,
  options?: { readonly unit?: string; readonly symbol?: string },
): string => {
  const unit = options?.unit?.trim() ?? '';
  const withUnit = (n: number, text: string) =>
    unit && n !== 0 ? `${text} ${unit}` : text;
  const lo = bounds.gt ?? bounds.ge;
  const hi = bounds.lt ?? bounds.le;
  const loInc = bounds.ge !== undefined;
  const hiInc = bounds.le !== undefined;
  if (lo !== undefined && hi !== undefined) {
    const suffix = unit && (lo !== 0 || hi !== 0) ? ` ${unit}` : '';
    if (options?.symbol) {
      const loOp = loInc ? '≤' : '<';
      const hiOp = hiInc ? '≤' : '<';
      return `${formatBoundValue(lo)} ${loOp} ${options.symbol} ${hiOp} ${formatBoundValue(hi)}${suffix}`;
    }
    return `${loInc ? '[' : '('}${formatBoundValue(lo)}, ${formatBoundValue(hi)}${hiInc ? ']' : ')'}${suffix}`;
  }
  if (lo !== undefined) {
    return withUnit(lo, `${loInc ? '≥' : '>'} ${formatBoundValue(lo)}`);
  }
  if (hi !== undefined) {
    return withUnit(hi, `${hiInc ? '≤' : '<'} ${formatBoundValue(hi)}`);
  }
  return '';
};

const choiceKey = (value: number, numericType: NumericKind): string =>
  numericType === 'int'
    ? String(Object.is(value, -0) ? 0 : value)
    : Object.is(value, -0)
      ? '-0'
      : String(value);

const choiceValueText = (value: number): string =>
  Object.is(value, -0) ? '-0.0' : String(value);

export const matchesInputChoice = (
  value: number,
  choices: readonly InputChoice[],
): boolean => choices.some((choice) => Object.is(value, choice.value));

export const formatInputChoices = (choices: readonly InputChoice[]): string =>
  choices
    .map((choice) =>
      choice.label
        ? `${choiceValueText(choice.value)} (${choice.label})`
        : choiceValueText(choice.value),
    )
    .join(', ');

export const inputParameterShape = {
  name: PythonIdentifierSchema,
  numericType: NumericKindSchema,
  glyph: NonemptyStringSchema,
  description: NonemptyStringSchema,
  unit: z.string(),
  default: z.number().optional(),
  defaultNumericKind: NumericKindSchema.optional(),
  choices: z.array(InputChoiceSchema).min(1).optional(),
  bounds: InputBoundsSchema.optional(),
};

export function addInputConstraintIssues(
  constraints: {
    readonly numericType?: NumericKind;
    readonly choices?: readonly InputChoice[];
    readonly bounds?: InputBounds;
  },
  ctx: z.RefinementCtx,
): boolean {
  const effectiveKind: NumericKind = constraints.numericType ?? 'float';
  if (constraints.choices !== undefined) {
    const seen = new Set<string>();
    for (const [index, choice] of constraints.choices.entries()) {
      const issue = contractNumericValueIssue({
        value: choice.value,
        numericKind: effectiveKind,
      });
      if (issue) {
        ctx.addIssue({
          code: 'custom',
          path: ['choices', index, 'value'],
          message: issue.message,
          params: { diagnosticCode: issue.code },
        });
        continue;
      }
      const key = choiceKey(choice.value, effectiveKind);
      if (seen.has(key)) {
        ctx.addIssue({
          code: 'custom',
          path: ['choices', index, 'value'],
          message: `Duplicate choice value ${choiceValueText(choice.value)}`,
          params: { diagnosticCode: 'DUPLICATE_INPUT_CHOICE' },
        });
      } else {
        seen.add(key);
      }
    }
  }
  let boundsValid = true;
  if (constraints.bounds !== undefined) {
    if (constraints.choices !== undefined) {
      boundsValid = false;
      ctx.addIssue({
        code: 'custom',
        path: ['bounds'],
        message: 'A parameter cannot declare both choices and bounds',
        params: { diagnosticCode: 'INVALID_BOUNDS' },
      });
    }
    if (!addInputBoundsIssues(constraints.bounds, constraints.numericType, ctx)) {
      boundsValid = false;
    }
  }
  return boundsValid;
}

export function addInputParameterIssues(
  parameter: {
    readonly numericType: NumericKind;
    readonly unit?: string;
    readonly default?: number;
    readonly defaultNumericKind?: NumericKind;
    readonly choices?: readonly InputChoice[];
    readonly bounds?: InputBounds;
  },
  ctx: z.RefinementCtx,
): void {
  const boundsValid = addInputConstraintIssues(parameter, ctx);
  if (parameter.default === undefined) {
    if (parameter.defaultNumericKind !== undefined)
      ctx.addIssue({
        code: 'custom',
        path: ['defaultNumericKind'],
        message: 'Numeric kind requires a default value',
        params: { diagnosticCode: 'ORPHAN_DEFAULT_NUMERIC_KIND' },
      });
    return;
  }
  const kind = parameter.defaultNumericKind ?? parameter.numericType;
  const issue = contractNumericValueIssue({
    value: parameter.default,
    numericKind: kind,
  });
  if (issue)
    ctx.addIssue({
      code: 'custom',
      path: ['default'],
      message: issue.message,
      params: { diagnosticCode: issue.code },
    });
  if (parameter.numericType === 'int' && kind !== 'int')
    ctx.addIssue({
      code: 'custom',
      path: ['defaultNumericKind'],
      message: 'An integer input requires an integer default',
      params: { diagnosticCode: 'NUMERIC_KIND_MISMATCH' },
    });
  if (
    !issue &&
    !(parameter.numericType === 'int' && kind !== 'int') &&
    parameter.choices !== undefined &&
    !matchesInputChoice(parameter.default, parameter.choices)
  )
    ctx.addIssue({
      code: 'custom',
      path: ['default'],
      message: `Default value must be one of: ${formatInputChoices(parameter.choices)}`,
      params: { diagnosticCode: 'INVALID_DEFAULT_CHOICE' },
    });
  if (
    !issue &&
    !(parameter.numericType === 'int' && kind !== 'int') &&
    parameter.bounds !== undefined &&
    boundsValid &&
    !matchesInputBounds(parameter.default, parameter.bounds)
  )
    ctx.addIssue({
      code: 'custom',
      path: ['default'],
      message: `Default value must satisfy ${formatInputBounds(parameter.bounds, { unit: parameter.unit })}`,
      params: { diagnosticCode: 'INVALID_DEFAULT_BOUNDS' },
    });
}

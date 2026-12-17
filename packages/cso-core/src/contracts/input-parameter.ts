import { z } from 'zod';
import { NonemptyStringSchema, PythonIdentifierSchema } from './common.ts';
import {
  type NumericKind,
  NumericKindSchema,
  contractNumericValueIssue,
  numericValueIssue,
} from './numbers.ts';

export const InputChoiceSchema = z.strictObject({
  value: z.number(),
  label: NonemptyStringSchema.optional(),
});

export type InputChoice = z.infer<typeof InputChoiceSchema>;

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
};

export function addInputParameterIssues(
  parameter: {
    readonly numericType: NumericKind;
    readonly default?: number;
    readonly defaultNumericKind?: NumericKind;
    readonly choices?: readonly InputChoice[];
  },
  ctx: z.RefinementCtx,
): void {
  if (parameter.choices !== undefined) {
    const seen = new Set<string>();
    for (const [index, choice] of parameter.choices.entries()) {
      const issue = contractNumericValueIssue({
        value: choice.value,
        numericKind: parameter.numericType,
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
      const key = choiceKey(choice.value, parameter.numericType);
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
  const issue = numericValueIssue({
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
}

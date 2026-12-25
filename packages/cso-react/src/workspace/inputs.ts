import {
  matchesInputBounds,
  matchesInputChoice,
  type NumericKind,
} from '@cs-object/core';

export interface WorkspaceInputChoice {
  readonly value: number;
  readonly label?: string;
}

export interface WorkspaceInputBounds {
  readonly gt?: number;
  readonly ge?: number;
  readonly lt?: number;
  readonly le?: number;
  readonly reason?: string;
}

export interface WorkspaceInputField {
  readonly name: string;
  readonly description: string;
  readonly unit: string;
  readonly numericType: NumericKind;
  readonly choices?: readonly WorkspaceInputChoice[];
  readonly bounds?: WorkspaceInputBounds;
}

export interface DefaultableNumericInput {
  readonly name: string;
  readonly numericType: NumericKind;
  readonly default?: number;
  readonly defaultNumericKind?: NumericKind;
  readonly choices?: readonly WorkspaceInputChoice[];
  readonly bounds?: WorkspaceInputBounds;
}

const decimalInput = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/;
const jsonNumber = /^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?$/;

export function formatSignedNumber(value: number): string {
  return Object.is(value, -0) ? '-0' : String(value);
}

export function formatNumericInputText(
  value: number,
  kind?: NumericKind,
): string {
  if (Object.is(value, -0)) return kind === 'int' ? '0' : '-0.0';
  if (Number.isInteger(value) && !Number.isSafeInteger(value)) {
    return value.toExponential();
  }
  const text = String(value);
  return kind === 'float' && !/[.eE]/.test(text) ? `${text}.0` : text;
}

export function formatDefaultInputValue(
  input: Pick<
    DefaultableNumericInput,
    'numericType' | 'default' | 'defaultNumericKind' | 'choices'
  >,
): string {
  if (input.default === undefined) return '';
  return formatNumericInputText(
    input.default,
    input.choices
      ? input.numericType
      : (input.defaultNumericKind ?? input.numericType),
  );
}

function isStringMap(
  value:
    | ReadonlyMap<string, string>
    | Readonly<Record<string, string>>
    | undefined,
): value is ReadonlyMap<string, string> {
  return value instanceof Map;
}

export function defaultInputValues(
  inputs: readonly Pick<
    DefaultableNumericInput,
    'name' | 'numericType' | 'default' | 'defaultNumericKind' | 'choices'
  >[],
  overrides?: ReadonlyMap<string, string> | Readonly<Record<string, string>>,
): Record<string, string> {
  return Object.fromEntries(
    inputs.map((input) => {
      const override = isStringMap(overrides)
        ? overrides.get(input.name)
        : overrides && Object.hasOwn(overrides, input.name)
          ? overrides[input.name]
          : undefined;
      return [input.name, override ?? formatDefaultInputValue(input)];
    }),
  );
}

export function readInputValue(
  values: Readonly<Record<string, string>>,
  name: string,
): string {
  return Object.hasOwn(values, name) ? values[name] : '';
}

export function parseInputJsonToken(
  raw: string,
  name: string,
  numericType: NumericKind,
): string {
  const text = raw.trim();
  const value = Number(text);
  if (!text || !decimalInput.test(text) || !Number.isFinite(value)) {
    throw new Error(`Enter a finite value for ${name}`);
  }
  const hasFloatSyntax = /[.eE]/.test(text);
  if (numericType === 'int' && hasFloatSyntax) {
    throw new Error(
      `${name} requires an integer token without a decimal or exponent`,
    );
  }
  if (numericType === 'int' && !Number.isSafeInteger(value)) {
    throw new Error(`${name} requires a safe integer`);
  }
  if (!hasFloatSyntax && !Number.isSafeInteger(value)) {
    throw new Error(
      `${name} requires a safe integer; use a decimal or exponent for floats`,
    );
  }
  if (Object.is(value, -0)) return numericType === 'int' ? '0' : '-0.0';
  return jsonNumber.test(text)
    ? text
    : formatNumericInputText(value, hasFloatSyntax ? 'float' : 'int');
}

export function isPreservableInputValue(
  raw: string,
  input: Pick<
    DefaultableNumericInput,
    'name' | 'numericType' | 'choices' | 'bounds'
  >,
): boolean {
  try {
    parseInputJsonToken(raw, input.name, input.numericType);
  } catch {
    return false;
  }
  const numeric = Number(raw.trim());
  if (
    input.choices &&
    input.choices.length > 0 &&
    !matchesInputChoice(numeric, input.choices)
  ) {
    return false;
  }
  if (input.bounds && !matchesInputBounds(numeric, input.bounds)) {
    return false;
  }
  return true;
}

export function mergeReloadedInputValues(
  inputs: readonly DefaultableNumericInput[],
  previousValues: Readonly<Record<string, string>>,
): Record<string, string> {
  const next: Record<string, string> = {};
  for (const input of inputs) {
    const previous = Object.hasOwn(previousValues, input.name)
      ? previousValues[input.name]
      : undefined;
    if (previous !== undefined && isPreservableInputValue(previous, input)) {
      next[input.name] = previous;
    } else {
      next[input.name] = formatDefaultInputValue(input);
    }
  }
  return next;
}

export function applyNumericInputOverrides(
  inputs: readonly DefaultableNumericInput[],
  baseValues: Readonly<Record<string, string>>,
  overrides: Readonly<Record<string, number>>,
): {
  readonly values: Record<string, string>;
  readonly appliedCount: number;
} {
  const next: Record<string, string> = { ...baseValues };
  let appliedCount = 0;
  for (const input of inputs) {
    if (!Object.hasOwn(overrides, input.name)) continue;
    const numeric = overrides[input.name];
    if (typeof numeric !== 'number' || !Number.isFinite(numeric)) continue;
    const formatted = formatNumericInputText(numeric, input.numericType);
    if (!isPreservableInputValue(formatted, input)) continue;
    next[input.name] = formatted;
    appliedCount += 1;
  }
  return { values: next, appliedCount };
}

export function canCalculateInputValues(
  inputs: readonly DefaultableNumericInput[],
  values: Readonly<Record<string, string>>,
): boolean {
  return inputs.every((input) => {
    const raw = readInputValue(values, input.name);
    return raw.trim().length > 0 && isPreservableInputValue(raw, input);
  });
}

export function formatBoundValue(value: number): string {
  return Object.is(value, -0) ? '0' : String(value);
}

export function formatBoundsHint(bounds: WorkspaceInputBounds): string {
  const lo = bounds.gt ?? bounds.ge;
  const hi = bounds.lt ?? bounds.le;
  const loInc = bounds.ge !== undefined;
  const hiInc = bounds.le !== undefined;
  if (lo !== undefined && hi !== undefined) {
    return `${loInc ? '[' : '('}${formatBoundValue(lo)}, ${formatBoundValue(hi)}${hiInc ? ']' : ')'}`;
  }
  if (lo !== undefined) {
    return `${loInc ? '≥' : '>'} ${formatBoundValue(lo)}`;
  }
  if (hi !== undefined) {
    return `${hiInc ? '≤' : '<'} ${formatBoundValue(hi)}`;
  }
  return '';
}

export function resolveInputBoundLimits(
  input: Pick<WorkspaceInputField, 'numericType' | 'bounds'>,
): { readonly min?: string; readonly max?: string } {
  const min =
    input.bounds?.ge !== undefined
      ? formatBoundValue(input.bounds.ge)
      : input.numericType === 'int' &&
          input.bounds?.gt !== undefined &&
          Number.isSafeInteger(input.bounds.gt) &&
          Number.isSafeInteger(input.bounds.gt + 1)
        ? String(input.bounds.gt + 1)
        : undefined;
  const max =
    input.bounds?.le !== undefined
      ? formatBoundValue(input.bounds.le)
      : input.numericType === 'int' &&
          input.bounds?.lt !== undefined &&
          Number.isSafeInteger(input.bounds.lt) &&
          Number.isSafeInteger(input.bounds.lt - 1)
        ? String(input.bounds.lt - 1)
        : undefined;
  return { min, max };
}

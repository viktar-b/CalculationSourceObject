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

export function canonicalWorkspaceInputToken(
  rawValue: string,
  input: Pick<DefaultableNumericInput, 'name' | 'numericType'>,
): string {
  const parsedToken = parseInputJsonToken(
    rawValue,
    input.name,
    input.numericType,
  );
  const numericValue = Number(parsedToken);
  const hasFloatSyntax = /[.eE]/.test(parsedToken);
  return formatNumericInputText(numericValue, hasFloatSyntax ? 'float' : 'int');
}

export function canonicalDefaultInputToken(
  input: Pick<
    DefaultableNumericInput,
    'numericType' | 'default' | 'defaultNumericKind' | 'choices'
  >,
): string | undefined {
  if (input.default === undefined || !Number.isFinite(input.default)) {
    return undefined;
  }
  return formatNumericInputText(
    input.default,
    input.defaultNumericKind ?? input.numericType,
  );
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

export type QueryInputOverrideReason =
  'unknown' | 'invalid' | 'choice' | 'bounds';

export interface QueryInputOverrideIssue {
  readonly key: string;
  readonly rawValue: string;
  readonly reason: QueryInputOverrideReason;
  readonly message: string;
}

export interface QueryInputOverrideResult {
  readonly values: Record<string, string>;
  readonly appliedKeys: readonly string[];
  readonly issues: readonly QueryInputOverrideIssue[];
}

const UNSAFE_PARAM_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function collectRawParamMap(
  rawParams:
    | Readonly<Record<string, string>>
    | URLSearchParams
    | Iterable<readonly [string, string]>
    | undefined,
): Map<string, string> {
  const collected = new Map<string, string>();
  if (!rawParams) return collected;
  if (rawParams instanceof URLSearchParams) {
    for (const [key, value] of rawParams.entries()) {
      if (!UNSAFE_PARAM_KEYS.has(key)) {
        collected.set(key, value);
      }
    }
    return collected;
  }
  if (Symbol.iterator in rawParams) {
    for (const [key, value] of rawParams) {
      if (!UNSAFE_PARAM_KEYS.has(key)) {
        collected.set(key, value);
      }
    }
    return collected;
  }
  for (const [key, value] of Object.entries(rawParams)) {
    if (!UNSAFE_PARAM_KEYS.has(key) && typeof value === 'string') {
      collected.set(key, value);
    }
  }
  return collected;
}

export function applyQueryInputOverrides(
  inputs: readonly DefaultableNumericInput[],
  baseValues: Readonly<Record<string, string>>,
  rawParams:
    | Readonly<Record<string, string>>
    | URLSearchParams
    | Iterable<readonly [string, string]>
    | undefined,
  options?: { readonly reservedKeys?: ReadonlySet<string> },
): QueryInputOverrideResult {
  const next: Record<string, string> = { ...baseValues };
  const appliedKeys: string[] = [];
  const issues: QueryInputOverrideIssue[] = [];
  const reservedKeys = options?.reservedKeys;
  const inputByName = new Map(inputs.map((input) => [input.name, input]));
  const params = collectRawParamMap(rawParams);

  for (const [key, rawValue] of params.entries()) {
    if (reservedKeys?.has(key)) continue;
    const input = inputByName.get(key);
    if (!input) {
      issues.push({
        key,
        rawValue,
        reason: 'unknown',
        message: `Unknown parameter "${key}"`,
      });
      continue;
    }

    let canonicalToken: string;
    try {
      canonicalToken = parseInputJsonToken(
        rawValue,
        input.name,
        input.numericType,
      );
    } catch (error) {
      issues.push({
        key,
        rawValue,
        reason: 'invalid',
        message:
          error instanceof Error
            ? error.message
            : `Invalid numeric value for ${input.name}`,
      });
      continue;
    }

    const numeric = Number(canonicalToken);
    if (
      input.choices &&
      input.choices.length > 0 &&
      !matchesInputChoice(numeric, input.choices)
    ) {
      issues.push({
        key,
        rawValue,
        reason: 'choice',
        message: `${input.name} value "${rawValue.trim()}" is not an allowed choice`,
      });
      continue;
    }

    if (input.bounds && !matchesInputBounds(numeric, input.bounds)) {
      const hint = formatBoundsHint(input.bounds);
      issues.push({
        key,
        rawValue,
        reason: 'bounds',
        message: hint
          ? `${input.name} value "${rawValue.trim()}" is outside bounds ${hint}`
          : `${input.name} value "${rawValue.trim()}" is outside allowed bounds`,
      });
      continue;
    }

    next[input.name] = formatNumericInputText(numeric, input.numericType);
    appliedKeys.push(input.name);
  }

  return { values: next, appliedKeys, issues };
}

export function diffInputValuesFromDefaults(
  inputs: readonly DefaultableNumericInput[],
  values: Readonly<Record<string, string>>,
): Record<string, string> {
  const diff: Record<string, string> = {};
  const sortedInputs = [...inputs].sort((left, right) =>
    left.name < right.name ? -1 : left.name > right.name ? 1 : 0,
  );
  for (const input of sortedInputs) {
    const raw = readInputValue(values, input.name).trim();
    if (!raw) continue;
    let canonicalToken: string;
    try {
      canonicalToken = canonicalWorkspaceInputToken(raw, input);
    } catch {
      continue;
    }
    const numeric = Number(canonicalToken);
    if (
      input.choices &&
      input.choices.length > 0 &&
      !matchesInputChoice(numeric, input.choices)
    ) {
      continue;
    }
    if (input.bounds && !matchesInputBounds(numeric, input.bounds)) {
      continue;
    }
    const defaultToken = canonicalDefaultInputToken(input);
    if (defaultToken !== undefined && canonicalToken === defaultToken) {
      continue;
    }
    diff[input.name] = canonicalToken;
  }
  return diff;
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

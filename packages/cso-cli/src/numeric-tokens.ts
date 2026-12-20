import { floatTokenPattern, jsonNumberPattern } from './json.ts';

export interface ParsedNumericToken {
  readonly value: number;
  readonly token: string;
}

export type NumericTokenErrorCode =
  | 'INVALID_JSON'
  | 'INVALID_OBJECT'
  | 'INVALID_NUMBER'
  | 'NON_SAFE_INTEGER'
  | 'NON_INTEGER_TOKEN'
  | 'UNSAFE_INTEGER_TOKEN';

export class NumericTokenError extends Error {
  constructor(
    readonly code: NumericTokenErrorCode,
    message: string,
  ) {
    super(message);
  }
}

export function parseNumericToken(
  rawToken: string,
  options?: {
    readonly numericType?: 'int' | 'float';
    readonly name?: string;
  },
): ParsedNumericToken {
  const value = Number(rawToken);
  const label = options?.name;
  const numericType = options?.numericType;
  if (!jsonNumberPattern.test(rawToken) || !Number.isFinite(value)) {
    throw new NumericTokenError(
      'INVALID_NUMBER',
      label
        ? `${label} requires a finite ${numericType === 'int' ? 'safe integer' : 'number'}`
        : 'Inputs must be finite JSON numbers; integer tokens must be in the safe integer range',
    );
  }
  const isFloatToken = floatTokenPattern.test(rawToken);
  if (numericType === 'int') {
    if (!Number.isSafeInteger(value)) {
      throw new NumericTokenError(
        'NON_SAFE_INTEGER',
        label
          ? `${label} requires a finite safe integer`
          : 'Inputs must be finite JSON numbers; integer tokens must be in the safe integer range',
      );
    }
    if (isFloatToken) {
      throw new NumericTokenError(
        'NON_INTEGER_TOKEN',
        label
          ? `${label} requires an integer token without a decimal or exponent`
          : 'Integer input requires an integer token without a decimal or exponent',
      );
    }
    return {
      value: Object.is(value, -0) ? 0 : value,
      token: Object.is(value, -0) ? '0' : rawToken,
    };
  }
  if (!isFloatToken && !Number.isSafeInteger(value)) {
    throw new NumericTokenError(
      'UNSAFE_INTEGER_TOKEN',
      label
        ? 'Integer tokens must be within the safe integer range; use a decimal or exponent for floats'
        : 'Inputs must be finite JSON numbers; integer tokens must be in the safe integer range',
    );
  }
  // Keep -0 as -0.0 because Python parses JSON -0 as the integer 0,
  // and float signed-zero checks require -0.0.
  return {
    value,
    token: Object.is(value, -0) ? '-0.0' : rawToken,
  };
}

const stickyNumberPattern = /-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/y;

function skipJsonWhitespace(text: string, start: number): number {
  let pos = start;
  while (pos < text.length) {
    const code = text.charCodeAt(pos);
    if (code === 0x20 || code === 0x09 || code === 0x0a || code === 0x0d) {
      pos += 1;
    } else {
      break;
    }
  }
  return pos;
}

function readJsonString(
  text: string,
  start: number,
): { value: string; next: number } {
  if (text[start] !== '"') {
    throw new NumericTokenError('INVALID_OBJECT', 'Expected JSON string key');
  }
  let pos = start + 1;
  while (pos < text.length) {
    const ch = text[pos];
    if (ch === '\\') {
      pos += 2;
      continue;
    }
    if (ch === '"') {
      const parsed: unknown = JSON.parse(text.slice(start, pos + 1));
      if (typeof parsed !== 'string') {
        throw new NumericTokenError('INVALID_OBJECT', 'Invalid input name');
      }
      return { value: parsed, next: pos + 1 };
    }
    pos += 1;
  }
  throw new NumericTokenError('INVALID_JSON', 'Unterminated JSON string');
}

function readFlatObjectTokens(
  text: string,
  start: number,
): { entries: [string, string][]; next: number } {
  let pos = skipJsonWhitespace(text, start);
  if (text[pos] !== '{') {
    throw new NumericTokenError(
      'INVALID_OBJECT',
      'Expected a JSON object of numbers',
    );
  }
  pos = skipJsonWhitespace(text, pos + 1);
  const entries: [string, string][] = [];
  if (text[pos] === '}') {
    return { entries, next: pos + 1 };
  }
  while (pos < text.length) {
    const key = readJsonString(text, pos);
    pos = skipJsonWhitespace(text, key.next);
    if (text[pos] !== ':') {
      throw new NumericTokenError(
        'INVALID_OBJECT',
        'Expected a JSON object of numbers',
      );
    }
    pos = skipJsonWhitespace(text, pos + 1);
    stickyNumberPattern.lastIndex = pos;
    const match = stickyNumberPattern.exec(text);
    if (!match) {
      throw new NumericTokenError(
        'INVALID_NUMBER',
        'Expected a JSON object of numbers',
      );
    }
    const token = match[0];
    pos = skipJsonWhitespace(text, pos + token.length);
    entries.push([key.value, token]);
    if (text[pos] === '}') {
      return { entries, next: pos + 1 };
    }
    if (text[pos] !== ',') {
      throw new NumericTokenError(
        'INVALID_OBJECT',
        'Expected a JSON object of numbers',
      );
    }
    pos = skipJsonWhitespace(text, pos + 1);
  }
  throw new NumericTokenError('INVALID_JSON', 'Unterminated JSON object');
}

export function readFlatJsonNumberTokens(
  text: string,
  options?: { readonly wrapperKey?: string; readonly prevalidated?: boolean },
): [string, string][] {
  if (!options?.prevalidated) {
    try {
      JSON.parse(text);
    } catch {
      throw new NumericTokenError('INVALID_JSON', 'Invalid JSON');
    }
  }
  let pos = skipJsonWhitespace(text, 0);
  if (options?.wrapperKey !== undefined) {
    if (text[pos] !== '{') {
      throw new NumericTokenError(
        'INVALID_OBJECT',
        `Request must contain only an ${options.wrapperKey} object`,
      );
    }
    pos = skipJsonWhitespace(text, pos + 1);
    const key = readJsonString(text, pos);
    if (key.value !== options.wrapperKey) {
      throw new NumericTokenError(
        'INVALID_OBJECT',
        `Request must contain only an ${options.wrapperKey} object`,
      );
    }
    pos = skipJsonWhitespace(text, key.next);
    if (text[pos] !== ':') {
      throw new NumericTokenError(
        'INVALID_OBJECT',
        `Request must contain only an ${options.wrapperKey} object`,
      );
    }
    const inner = readFlatObjectTokens(text, pos + 1);
    pos = skipJsonWhitespace(text, inner.next);
    if (text[pos] !== '}') {
      throw new NumericTokenError(
        'INVALID_OBJECT',
        `Request must contain only an ${options.wrapperKey} object`,
      );
    }
    pos = skipJsonWhitespace(text, pos + 1);
    if (pos !== text.length) {
      throw new NumericTokenError('INVALID_JSON', 'Unexpected trailing tokens');
    }
    return inner.entries;
  }
  const result = readFlatObjectTokens(text, pos);
  pos = skipJsonWhitespace(text, result.next);
  if (pos !== text.length) {
    throw new NumericTokenError('INVALID_JSON', 'Unexpected trailing tokens');
  }
  return result.entries;
}

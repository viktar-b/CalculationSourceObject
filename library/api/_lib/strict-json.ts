export const jsonNumberPattern =
  /^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?$/;

export const floatTokenPattern = /[.eE]/;

export const DEFAULT_MAX_JSON_DEPTH = 512;

export interface StrictJsonNumberTokens {
  getProperty(
    container: Record<string, unknown>,
    key: string,
  ): string | undefined;
  getElement(container: readonly unknown[], index: number): string | undefined;
}

export interface StrictJsonParseResult {
  readonly value: unknown;
  readonly tokens: StrictJsonNumberTokens;
}

export type JsonInputNumberValidationResult =
  | { readonly ok: true; readonly value: number; readonly token: string }
  | { readonly ok: false; readonly message: string };

const isDigit = (code: number): boolean => code >= 0x30 && code <= 0x39;

const hexValue = (code: number): number => {
  if (code >= 0x30 && code <= 0x39) return code - 0x30;
  if (code >= 0x41 && code <= 0x46) return code - 0x37;
  if (code >= 0x61 && code <= 0x66) return code - 0x57;
  return -1;
};

const emptyTokens: StrictJsonNumberTokens = {
  getProperty: () => undefined,
  getElement: () => undefined,
};

function parseInternal(
  text: string,
  captureTokens: boolean,
  maxDepth = DEFAULT_MAX_JSON_DEPTH,
): StrictJsonParseResult {
  const length = text.length;
  let pos = 0;
  let lastNumberToken: string | undefined;
  const objectTokens = captureTokens
    ? new WeakMap<object, Map<string, string>>()
    : undefined;
  const arrayTokens = captureTokens
    ? new WeakMap<readonly unknown[], (string | undefined)[]>()
    : undefined;

  const skipWhitespace = (): void => {
    while (pos < length) {
      const code = text.charCodeAt(pos);
      if (code === 0x20 || code === 0x09 || code === 0x0a || code === 0x0d) {
        pos += 1;
      } else {
        break;
      }
    }
  };

  const parseString = (): string => {
    if (pos >= length || text.charCodeAt(pos) !== 0x22) {
      throw new SyntaxError(`Expected JSON string at position ${pos}`);
    }
    pos += 1;
    let chunkStart = pos;
    let output = '';
    let hasEscape = false;
    while (pos < length) {
      const code = text.charCodeAt(pos);
      if (code === 0x22) {
        const result = hasEscape
          ? output + text.slice(chunkStart, pos)
          : text.slice(chunkStart, pos);
        pos += 1;
        return result;
      }
      if (code < 0x20) {
        throw new SyntaxError(
          `Unescaped control character in JSON string at position ${pos}`,
        );
      }
      if (code === 0x5c) {
        hasEscape = true;
        output += text.slice(chunkStart, pos);
        pos += 1;
        if (pos >= length) {
          throw new SyntaxError('Unterminated escape sequence in JSON string');
        }
        const esc = text.charCodeAt(pos);
        switch (esc) {
          case 0x22:
            output += '"';
            pos += 1;
            break;
          case 0x5c:
            output += '\\';
            pos += 1;
            break;
          case 0x2f:
            output += '/';
            pos += 1;
            break;
          case 0x62:
            output += '\b';
            pos += 1;
            break;
          case 0x66:
            output += '\f';
            pos += 1;
            break;
          case 0x6e:
            output += '\n';
            pos += 1;
            break;
          case 0x72:
            output += '\r';
            pos += 1;
            break;
          case 0x74:
            output += '\t';
            pos += 1;
            break;
          case 0x75: {
            if (pos + 4 >= length) {
              throw new SyntaxError(
                `Incomplete Unicode escape in JSON string at position ${pos}`,
              );
            }
            const h0 = hexValue(text.charCodeAt(pos + 1));
            const h1 = hexValue(text.charCodeAt(pos + 2));
            const h2 = hexValue(text.charCodeAt(pos + 3));
            const h3 = hexValue(text.charCodeAt(pos + 4));
            if ((h0 | h1 | h2 | h3) < 0) {
              throw new SyntaxError(
                `Invalid Unicode escape in JSON string at position ${pos}`,
              );
            }
            output += String.fromCharCode(
              (h0 << 12) | (h1 << 8) | (h2 << 4) | h3,
            );
            pos += 5;
            break;
          }
          default:
            throw new SyntaxError(
              `Invalid escape sequence in JSON string at position ${pos}`,
            );
        }
        chunkStart = pos;
        continue;
      }
      pos += 1;
    }
    throw new SyntaxError('Unterminated JSON string');
  };

  const parseNumber = (): number => {
    const start = pos;
    if (text.charCodeAt(pos) === 0x2d) {
      pos += 1;
      if (pos >= length) {
        throw new SyntaxError(`Invalid JSON number at position ${start}`);
      }
    }
    const first = text.charCodeAt(pos);
    if (first === 0x30) {
      pos += 1;
      if (pos < length && isDigit(text.charCodeAt(pos))) {
        throw new SyntaxError(
          `Leading zero is not allowed in JSON number at position ${start}`,
        );
      }
    } else if (first >= 0x31 && first <= 0x39) {
      pos += 1;
      while (pos < length && isDigit(text.charCodeAt(pos))) {
        pos += 1;
      }
    } else {
      throw new SyntaxError(`Invalid JSON number at position ${start}`);
    }

    if (pos < length && text.charCodeAt(pos) === 0x2e) {
      pos += 1;
      if (pos >= length || !isDigit(text.charCodeAt(pos))) {
        throw new SyntaxError(
          `Missing fractional digits in JSON number at position ${start}`,
        );
      }
      while (pos < length && isDigit(text.charCodeAt(pos))) {
        pos += 1;
      }
    }

    if (pos < length) {
      const exp = text.charCodeAt(pos);
      if (exp === 0x65 || exp === 0x45) {
        pos += 1;
        if (pos < length) {
          const sign = text.charCodeAt(pos);
          if (sign === 0x2b || sign === 0x2d) {
            pos += 1;
          }
        }
        if (pos >= length || !isDigit(text.charCodeAt(pos))) {
          throw new SyntaxError(
            `Missing exponent digits in JSON number at position ${start}`,
          );
        }
        while (pos < length && isDigit(text.charCodeAt(pos))) {
          pos += 1;
        }
      }
    }

    const raw = text.slice(start, pos);
    if (captureTokens) {
      lastNumberToken = raw;
    }
    return Number(raw);
  };

  const parseObject = (depth: number): Record<string, unknown> => {
    if (depth >= maxDepth) {
      throw new SyntaxError(
        `JSON nesting depth exceeds maximum of ${maxDepth}`,
      );
    }
    pos += 1;
    skipWhitespace();
    const result: Record<string, unknown> = {};
    if (pos < length && text.charCodeAt(pos) === 0x7d) {
      pos += 1;
      lastNumberToken = undefined;
      return result;
    }
    const seenKeys = new Set<string>();
    let propTokens: Map<string, string> | undefined;
    const childDepth = depth + 1;

    while (true) {
      if (pos >= length || text.charCodeAt(pos) !== 0x22) {
        throw new SyntaxError(
          `Expected JSON object property name at position ${pos}`,
        );
      }
      const key = parseString();
      if (seenKeys.has(key)) {
        throw new Error(`Duplicate JSON key ${JSON.stringify(key)}`);
      }
      seenKeys.add(key);
      skipWhitespace();
      if (pos >= length || text.charCodeAt(pos) !== 0x3a) {
        throw new SyntaxError(
          `Expected ':' after object key at position ${pos}`,
        );
      }
      pos += 1;
      skipWhitespace();
      lastNumberToken = undefined;
      const value = parseValue(childDepth);
      if (captureTokens && lastNumberToken !== undefined) {
        if (propTokens === undefined) {
          propTokens = new Map<string, string>();
        }
        propTokens.set(key, lastNumberToken);
      }
      if (key === '__proto__') {
        Object.defineProperty(result, key, {
          value,
          writable: true,
          enumerable: true,
          configurable: true,
        });
      } else {
        result[key] = value;
      }
      skipWhitespace();
      if (pos >= length) {
        throw new SyntaxError('Unterminated JSON object');
      }
      const sep = text.charCodeAt(pos);
      if (sep === 0x2c) {
        pos += 1;
        skipWhitespace();
        continue;
      }
      if (sep === 0x7d) {
        pos += 1;
        break;
      }
      throw new SyntaxError(
        `Expected ',' or '}' in JSON object at position ${pos}`,
      );
    }

    if (objectTokens !== undefined && propTokens !== undefined) {
      objectTokens.set(result, propTokens);
    }
    lastNumberToken = undefined;
    return result;
  };

  const parseArray = (depth: number): unknown[] => {
    if (depth >= maxDepth) {
      throw new SyntaxError(
        `JSON nesting depth exceeds maximum of ${maxDepth}`,
      );
    }
    pos += 1;
    skipWhitespace();
    const result: unknown[] = [];
    if (pos < length && text.charCodeAt(pos) === 0x5d) {
      pos += 1;
      lastNumberToken = undefined;
      return result;
    }
    let elemTokens: (string | undefined)[] | undefined;
    const childDepth = depth + 1;

    while (true) {
      lastNumberToken = undefined;
      const value = parseValue(childDepth);
      const index = result.length;
      result.push(value);
      if (captureTokens && lastNumberToken !== undefined) {
        if (elemTokens === undefined) {
          elemTokens = [];
        }
        elemTokens[index] = lastNumberToken;
      }
      skipWhitespace();
      if (pos >= length) {
        throw new SyntaxError('Unterminated JSON array');
      }
      const sep = text.charCodeAt(pos);
      if (sep === 0x2c) {
        pos += 1;
        skipWhitespace();
        continue;
      }
      if (sep === 0x5d) {
        pos += 1;
        break;
      }
      throw new SyntaxError(
        `Expected ',' or ']' in JSON array at position ${pos}`,
      );
    }

    if (arrayTokens !== undefined && elemTokens !== undefined) {
      arrayTokens.set(result, elemTokens);
    }
    lastNumberToken = undefined;
    return result;
  };

  const parseValue = (depth: number): unknown => {
    if (pos >= length) {
      throw new SyntaxError('Unexpected end of JSON input');
    }
    const code = text.charCodeAt(pos);
    if (code === 0x7b) return parseObject(depth);
    if (code === 0x5b) return parseArray(depth);
    if (code === 0x22) return parseString();
    if (code === 0x2d || isDigit(code)) return parseNumber();
    if (code === 0x74 && text.startsWith('true', pos)) {
      pos += 4;
      return true;
    }
    if (code === 0x66 && text.startsWith('false', pos)) {
      pos += 5;
      return false;
    }
    if (code === 0x6e && text.startsWith('null', pos)) {
      pos += 4;
      return null;
    }
    throw new SyntaxError(`Unexpected token in JSON at position ${pos}`);
  };

  skipWhitespace();
  const value = parseValue(0);
  skipWhitespace();
  if (pos !== length) {
    throw new SyntaxError(
      `Unexpected trailing character in JSON at position ${pos}`,
    );
  }

  const tokens: StrictJsonNumberTokens =
    objectTokens !== undefined && arrayTokens !== undefined
      ? {
          getProperty: (container, key) =>
            objectTokens.get(container)?.get(key),
          getElement: (container, index) => arrayTokens.get(container)?.[index],
        }
      : emptyTokens;

  return { value, tokens };
}

export function parseStrictJson(text: string): unknown {
  return parseInternal(text, false).value;
}

export function parseStrictJsonWithTokens(text: string): StrictJsonParseResult {
  return parseInternal(text, true);
}

export function validateJsonInputNumber(
  name: string,
  value: unknown,
  rawToken: string | undefined,
  numericType: 'int' | 'float',
): JsonInputNumberValidationResult {
  if (
    typeof value !== 'number' ||
    !Number.isFinite(value) ||
    (numericType === 'int' && !Number.isSafeInteger(value))
  ) {
    return {
      ok: false,
      message: `${name} requires a finite ${numericType === 'int' ? 'safe integer' : 'number'}`,
    };
  }
  if (rawToken === undefined) {
    return { ok: false, message: 'inputs must be an object of JSON numbers' };
  }
  if (!jsonNumberPattern.test(rawToken) || !Number.isFinite(Number(rawToken))) {
    return {
      ok: false,
      message: `${name} requires a finite ${numericType === 'int' ? 'safe integer' : 'number'}`,
    };
  }
  const isFloatToken = floatTokenPattern.test(rawToken);
  if (numericType === 'int') {
    if (!Number.isSafeInteger(Number(rawToken))) {
      return { ok: false, message: `${name} requires a finite safe integer` };
    }
    if (isFloatToken) {
      return {
        ok: false,
        message: `${name} requires an integer token without a decimal or exponent`,
      };
    }
    const normalized = Object.is(value, -0) ? 0 : value;
    return {
      ok: true,
      value: normalized,
      token: Object.is(value, -0) ? '0' : rawToken,
    };
  }
  if (!isFloatToken && !Number.isSafeInteger(Number(rawToken))) {
    return {
      ok: false,
      message:
        'Integer tokens must be within the safe integer range; use a decimal or exponent for floats',
    };
  }
  return {
    ok: true,
    value,
    token: Object.is(value, -0) ? '-0.0' : rawToken,
  };
}

export function stringifyJson(value: unknown): string {
  const ancestors = new Set<object>();
  const encode = (item: unknown): string | undefined => {
    if (Object.is(item, -0)) return '-0.0';
    if (
      typeof item === 'number' &&
      Number.isFinite(item) &&
      Number.isInteger(item) &&
      !Number.isSafeInteger(item)
    ) {
      return item.toExponential();
    }
    if (item === null || typeof item !== 'object') {
      return JSON.stringify(item);
    }
    if (ancestors.has(item)) {
      throw new TypeError('Cannot serialize cyclic JSON');
    }
    ancestors.add(item);
    try {
      if (Array.isArray(item)) {
        return `[${Array.from(item, (child) => encode(child) ?? 'null').join(',')}]`;
      }
      const prototype: unknown = Object.getPrototypeOf(item);
      if (prototype !== Object.prototype && prototype !== null) {
        throw new TypeError('Expected a plain JSON object');
      }
      const fields = Object.entries(item).flatMap(([key, child]) => {
        const encoded = encode(child);
        return encoded === undefined
          ? []
          : [`${JSON.stringify(key)}:${encoded}`];
      });
      return `{${fields.join(',')}}`;
    } finally {
      ancestors.delete(item);
    }
  };
  const encoded = encode(value);
  if (encoded === undefined) {
    throw new TypeError('Expected a JSON value');
  }
  return encoded;
}

export function stringifyInputJson(
  inputs: Record<string, unknown>,
  inputTokens?: Readonly<Record<string, string>>,
): string {
  const fields = Object.entries(inputs).flatMap(([key, child]) => {
    const token =
      inputTokens && Object.hasOwn(inputTokens, key)
        ? inputTokens[key]
        : undefined;
    if (token !== undefined) {
      if (!jsonNumberPattern.test(token) || !Number.isFinite(Number(token))) {
        throw new TypeError(`Expected a finite JSON number token for ${key}`);
      }
      return [`${JSON.stringify(key)}:${token}`];
    }
    if (child === undefined) return [];
    return [`${JSON.stringify(key)}:${stringifyJson(child)}`];
  });
  return `{${fields.join(',')}}`;
}

export function jsonBytes(value: unknown): Buffer {
  return Buffer.from(stringifyJson(value), 'utf8');
}

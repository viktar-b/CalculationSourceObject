export const jsonNumberPattern =
  /^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?$/;

export const floatTokenPattern = /[.eE]/;

// Serialize JSON data without changing IEEE-754 negative zero. Python parses
// JSON -0 as the integer 0, so the transport must use the floating spelling -0.0.
// Callers supply parsed inputs, schema-validated reports or a validated CSO.
export function stringifyJson(value: unknown): string {
  const ancestors = new Set<object>();
  const encode = (item: unknown): string | undefined => {
    if (Object.is(item, -0)) {
      return '-0.0';
    }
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

// Serialize a flat input map while retaining validated raw JSON numeric tokens
// so Python keeps the caller's int vs float distinction (e.g. 1.0, 200e9, 1e-400).
export function stringifyInputJson(
  inputs: Record<string, unknown>,
  inputTokens?: Readonly<Record<string, string>>,
): string {
  const prototype: unknown = Object.getPrototypeOf(inputs);
  if (prototype !== Object.prototype && prototype !== null) {
    throw new TypeError('Expected a plain JSON object');
  }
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
    if (child === undefined) {
      return [];
    }
    return [`${JSON.stringify(key)}:${stringifyJson(child)}`];
  });
  return `{${fields.join(',')}}`;
}

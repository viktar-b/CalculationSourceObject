import { describe, expect, test } from 'vitest';
import { parseDevInputRequest } from '../src/dev-http.ts';
import {
  DEFAULT_MAX_JSON_DEPTH,
  parseStrictJson,
  parseStrictJsonWithTokens,
  validateJsonInputNumber,
} from '../src/strict-json.ts';

describe('linear strict JSON parser', () => {
  test('parses all RFC 8259 value types, escapes, surrogate pairs, whitespace, and __proto__ safely', () => {
    const text =
      ' \t\r\n{\n  "str": "a\\"b\\\\c\\/d\\be\\ff\\ng\\rh\\ti\\u0041\\uD83D\\uDE00",\n  "bools": [true, false, null],\n  "empty": [{}, []],\n  "nums": [0, -0, -0.0, 42, -12.34, 1e10, 2.5E-3, 1.0e+0],\n  "__proto__": 7.5\n}\r\n ';
    const parsed = parseStrictJson(text) as Record<string, unknown>;
    expect(parsed).toEqual(JSON.parse(text));
    expect(Object.getPrototypeOf(parsed)).toBe(Object.prototype);
    expect(Object.hasOwn(parsed, '__proto__')).toBe(true);
    expect(Object.getOwnPropertyDescriptor(parsed, '__proto__')?.value).toBe(
      7.5,
    );

    expect(parseStrictJson('true')).toBe(true);
    expect(parseStrictJson('false')).toBe(false);
    expect(parseStrictJson('null')).toBeNull();
    expect(parseStrictJson('"hello"')).toBe('hello');
    expect(Object.is(parseStrictJson('-0.0'), -0)).toBe(true);
  });

  test.each([
    '{"a":1,"a":2}',
    '{"a":1,"\\u0061":2}',
    '{"\\u0061":1,"\\u0061":2}',
    '{"outer":{"inner":1,"inner":2}}',
    '{"rows":[{"x":1,"y":2},{"x":3,"\\u0078":4}]}',
    '[{"a":[1,{"k":true,"k":false}]}]',
    '{"__proto__":1,"__proto__":2}',
    '{"constructor":1,"constructor":2}',
  ])('rejects duplicate object keys at every depth: %s', (text) => {
    expect(() => parseStrictJson(text)).toThrow('Duplicate JSON key');
    expect(() => parseStrictJsonWithTokens(text)).toThrow('Duplicate JSON key');
  });

  test('allows identical keys in sibling or nested scopes', () => {
    const text =
      '{"x":[{"x":1,"y":{"x":2}},{"x":3}],"str":"\\"x\\":1.0,\\"x\\":2.0"}';
    expect(parseStrictJson(text)).toEqual(JSON.parse(text));
  });

  test('preserves exact raw numeric tokens for objects and nested table arrays without wrapper bloat', () => {
    const text = JSON.stringify({
      fixed: {
        E: 210000,
        grade: 355,
      },
      columns: ['h', 'b', 'n', 'z', 'sci', 'wide', 'unsafe'],
      rows: [[0, 0, 0, 0, 0, 0, 0]],
    })
      .replace(
        '"E":210000,"grade":355',
        '"E":210000.0,"grade":355,"__proto__":1.5e2',
      )
      .replace(
        '[0,0,0,0,0,0,0]',
        '[1015.9, 355.0, 355, -0.0, 200e9, 9007199254740992.0, 9007199254740993]',
      );

    const { value, tokens } = parseStrictJsonWithTokens(text);
    const body = value as {
      fixed: Record<string, unknown>;
      columns: string[];
      rows: unknown[][];
    };
    // Plain JS values (no wrapper objects around numbers)
    expect(typeof body.fixed.E).toBe('number');
    expect(typeof body.rows[0][0]).toBe('number');
    expect(Object.is(body.rows[0][3], -0)).toBe(true);

    // Object property tokens
    expect(tokens.getProperty(body.fixed, 'E')).toBe('210000.0');
    expect(tokens.getProperty(body.fixed, 'grade')).toBe('355');
    expect(tokens.getProperty(body.fixed, '__proto__')).toBe('1.5e2');
    expect(tokens.getProperty(body.fixed, 'missing')).toBeUndefined();
    expect(tokens.getProperty(body, 'columns')).toBeUndefined();

    // Array element tokens
    expect(tokens.getElement(body.rows[0], 0)).toBe('1015.9');
    expect(tokens.getElement(body.rows[0], 1)).toBe('355.0');
    expect(tokens.getElement(body.rows[0], 2)).toBe('355');
    expect(tokens.getElement(body.rows[0], 3)).toBe('-0.0');
    expect(tokens.getElement(body.rows[0], 4)).toBe('200e9');
    expect(tokens.getElement(body.rows[0], 5)).toBe('9007199254740992.0');
    expect(tokens.getElement(body.rows[0], 6)).toBe('9007199254740993');
    expect(tokens.getElement(body.columns, 0)).toBeUndefined();
    expect(tokens.getElement(body.rows, 0)).toBeUndefined();
  });

  test('ignores JSON-like text inside strings when capturing numeric tokens', () => {
    const text = '{"note":"\\"x\\":1.0,\\"y\\":2.5","inputs":{"x":1,"y":-0.0}}';
    const { value, tokens } = parseStrictJsonWithTokens(text);
    const root = value as { note: string; inputs: Record<string, unknown> };
    expect(tokens.getProperty(root, 'note')).toBeUndefined();
    expect(tokens.getProperty(root.inputs, 'x')).toBe('1');
    expect(tokens.getProperty(root.inputs, 'y')).toBe('-0.0');
  });

  test('captures raw numeric token for unicode-escaped property keys', () => {
    const text = '{"inputs":{"\\u0077idth":1.0,"\\u0063ount":355.0}}';
    const { value, tokens } = parseStrictJsonWithTokens(text);
    const inputs = (value as { inputs: Record<string, unknown> }).inputs;
    expect(tokens.getProperty(inputs, 'width')).toBe('1.0');
    expect(tokens.getProperty(inputs, 'count')).toBe('355.0');
  });

  test('enforces nesting depth guard for objects and arrays', () => {
    const atLimit = `${'['.repeat(5)}1${']'.repeat(5)}`;
    expect(parseStrictJson(atLimit, { maxDepth: 5 })).toEqual([[[[[1]]]]]);

    const overLimitArr = `${'['.repeat(6)}1${']'.repeat(6)}`;
    expect(() => parseStrictJson(overLimitArr, { maxDepth: 5 })).toThrow(
      'nesting depth',
    );

    const overLimitObj = `${'{"a":'.repeat(6)}1${'}'.repeat(6)}`;
    expect(() =>
      parseStrictJsonWithTokens(overLimitObj, { maxDepth: 5 }),
    ).toThrow('nesting depth');

    const overDefault = `${'['.repeat(DEFAULT_MAX_JSON_DEPTH + 1)}${']'.repeat(DEFAULT_MAX_JSON_DEPTH + 1)}`;
    expect(() => parseStrictJson(overDefault)).toThrow('nesting depth');
  });

  test('validateJsonInputNumber classifies int, float, -0.0, scientific notation, and unsafe integers', () => {
    expect(validateJsonInputNumber('grade', 355, '355', 'int')).toEqual({
      ok: true,
      value: 355,
      token: '355',
    });
    expect(validateJsonInputNumber('grade', 355, '355.0', 'int')).toEqual({
      ok: false,
      message: 'grade requires an integer token without a decimal or exponent',
    });
    expect(validateJsonInputNumber('grade', -0, '-0.0', 'int')).toEqual({
      ok: false,
      message: 'grade requires an integer token without a decimal or exponent',
    });
    const intNegZero = validateJsonInputNumber('grade', -0, '-0', 'int');
    expect(intNegZero).toEqual({ ok: true, value: 0, token: '0' });
    if (intNegZero.ok) expect(Object.is(intNegZero.value, 0)).toBe(true);

    const floatNegZero = validateJsonInputNumber('x', -0, '-0.0', 'float');
    expect(floatNegZero.ok).toBe(true);
    if (floatNegZero.ok) {
      expect(Object.is(floatNegZero.value, -0)).toBe(true);
      expect(floatNegZero.token).toBe('-0.0');
    }
    expect(validateJsonInputNumber('E', 200e9, '200e9', 'float')).toEqual({
      ok: true,
      value: 200e9,
      token: '200e9',
    });
    expect(
      validateJsonInputNumber(
        'big',
        9007199254740992,
        '9007199254740992.0',
        'float',
      ),
    ).toEqual({
      ok: true,
      value: 9007199254740992,
      token: '9007199254740992.0',
    });
    expect(
      validateJsonInputNumber(
        'big',
        9007199254740992,
        '9007199254740993',
        'float',
      ),
    ).toEqual({
      ok: false,
      message:
        'Integer tokens must be within the safe integer range; use a decimal or exponent for floats',
    });
    expect(
      validateJsonInputNumber(
        'grade',
        9007199254740992,
        '9007199254740992.0',
        'int',
      ),
    ).toEqual({
      ok: false,
      message: 'grade requires a finite safe integer',
    });
  });

  test('parseDevInputRequest accepts unicode-escaped parameter keys and preserves raw tokens', () => {
    const def = {
      inputs: [
        {
          name: 'width',
          numericType: 'float' as const,
          glyph: 'w',
          description: 'Width',
          unit: 'm',
        },
        {
          name: 'grade',
          numericType: 'int' as const,
          glyph: 'g',
          description: 'Grade',
          unit: '',
        },
      ],
    };
    const parsed = parseDevInputRequest(
      '{"inputs":{"\\u0077idth":200e9,"\\u0067rade":355}}',
      def,
    );
    expect(parsed).toEqual({
      inputs: { width: 200e9, grade: 355 },
      inputTokens: { width: '200e9', grade: '355' },
    });
    expect(() =>
      parseDevInputRequest(
        '{"inputs":{"\\u0077idth":1.0,"\\u0067rade":355.0}}',
        def,
      ),
    ).toThrow('integer token');
  });

  test.each([
    '',
    '   ',
    '{',
    '}',
    '[',
    ']',
    '{"a":1,}',
    '{,"a":1}',
    '[1,]',
    '[,1]',
    '[1,,2]',
    '{"a" 1}',
    '{a:1}',
    "{'a':1}",
    '{"a":1} trailing',
    '01',
    '-01',
    '-00',
    '+1',
    '1.',
    '.5',
    '1e',
    '1e+',
    '1E-',
    '-',
    'NaN',
    'Infinity',
    '-Infinity',
    'undefined',
    'True',
    '"unterminated',
    '"raw\nnewline"',
    '"raw\x00null"',
    '"\\a"',
    '"\\\'"',
    '"\\u123"',
    '"\\uZZZZ"',
    '\uFEFF{}',
    '\f{}',
    '\v{}',
  ])('rejects malformed JSON input %j', (text) => {
    expect(() => parseStrictJson(text)).toThrow();
    expect(() => parseStrictJsonWithTokens(text)).toThrow();
  });

  test('validateJsonInputNumber rejects syntactically invalid or mismatched raw tokens', () => {
    expect(validateJsonInputNumber('x', 5, 'abc', 'int').ok).toBe(false);
    expect(validateJsonInputNumber('x', 5, '01', 'int').ok).toBe(false);
    expect(validateJsonInputNumber('x', 5, '6', 'int').ok).toBe(false);
    expect(validateJsonInputNumber('x', 5, '', 'float').ok).toBe(false);
    expect(validateJsonInputNumber('x', -0, '0.0', 'float').ok).toBe(false);
    expect(validateJsonInputNumber('x', 5, '5', 'int')).toEqual({
      ok: true,
      value: 5,
      token: '5',
    });
  });
});

import { expect, test } from 'vitest';
import { stringifyInputJson, stringifyJson } from '../src/json.ts';
import {
  NumericTokenError,
  parseNumericToken,
  readFlatJsonNumberTokens,
} from '../src/numeric-tokens.ts';

test('preserves nested negative zero without changing keys or string content', () => {
  const data = Object.fromEntries([
    ['x', -0],
    ['__proto__', [-0, 0, '-0.0', { value: -0 }]],
    ['quote"\\\n', 'literal -0.0 and "x":0'],
  ]);
  const parsed: unknown = JSON.parse(stringifyJson(data));
  expect(parsed).toEqual(data);
  expect(stringifyJson({ x: -0 })).toBe('{"x":-0.0}');
});

test('retains ordinary JSON escaping and optional field omission', () => {
  const shared = { value: 2.5e-30 };
  const data = {
    shared,
    again: shared,
    missing: undefined,
    values: [undefined, null, false, '長さ', Number.MAX_SAFE_INTEGER],
  };
  expect(stringifyJson(data)).toBe(JSON.stringify(data));
});

test('rejects cycles and non-JSON class instances', () => {
  const cyclic: { self?: unknown } = {};
  cyclic.self = cyclic;
  expect(() => stringifyJson(cyclic)).toThrow('cyclic JSON');
  expect(() => stringifyJson(new Date())).toThrow('plain JSON object');
});

test('keeps wide finite float transport spellings from becoming Python integers', () => {
  expect(
    stringifyJson({
      large: 1e20,
      negative: -1e20,
      safe: Number.MAX_SAFE_INTEGER,
    }),
  ).toBe('{"large":1e+20,"negative":-1e+20,"safe":9007199254740991}');
});

test('stringifyInputJson preserves validated numeric tokens and handles __proto__', () => {
  const inputs = Object.fromEntries([
    ['wholeFloat', 1],
    ['modulus', 200e9],
    ['wide', 5.97e24],
    ['boundary', 9007199254740992],
    ['underflow', 0],
    ['negZero', -0],
    ['plainInt', 1],
    ['fallback', 1e20],
    ['__proto__', 1],
  ]);
  const tokens = Object.fromEntries([
    ['wholeFloat', '1.0'],
    ['modulus', '200e9'],
    ['wide', '5.97e24'],
    ['boundary', '9007199254740992.0'],
    ['underflow', '1e-400'],
    ['negZero', '-0.0'],
    ['plainInt', '1'],
    ['__proto__', '1.0'],
  ]);
  expect(stringifyInputJson(inputs, tokens)).toBe(
    '{"wholeFloat":1.0,"modulus":200e9,"wide":5.97e24,"boundary":9007199254740992.0,"underflow":1e-400,"negZero":-0.0,"plainInt":1,"fallback":1e+20,"__proto__":1.0}',
  );
  expect(stringifyInputJson(Object.fromEntries([['__proto__', 2]]), {})).toBe(
    '{"__proto__":2}',
  );
  expect(() => stringifyInputJson({ x: 1 }, { x: '1,"y":2' })).toThrow(
    'finite JSON number token',
  );
  expect(() => stringifyInputJson({ x: 1 }, { x: '1e400' })).toThrow(
    'finite JSON number token',
  );
});

test('shared numeric token parser preserves -0, int/float distinctions, and escaped JSON keys', () => {
  expect(parseNumericToken('-0')).toEqual({ value: -0, token: '-0.0' });
  expect(Object.is(parseNumericToken('-0').value, -0)).toBe(true);
  expect(parseNumericToken('-0', { numericType: 'int', name: 'n' })).toEqual({
    value: 0,
    token: '0',
  });
  expect(
    Object.is(
      parseNumericToken('-0', { numericType: 'int', name: 'n' }).value,
      0,
    ),
  ).toBe(true);
  expect(
    parseNumericToken('-1e-400', { numericType: 'float', name: 'x' }),
  ).toEqual({
    value: -0,
    token: '-0.0',
  });
  expect(
    parseNumericToken('1e-400', { numericType: 'float', name: 'x' }),
  ).toEqual({
    value: 0,
    token: '1e-400',
  });
  expect(
    parseNumericToken('9007199254740991', { numericType: 'int', name: 'n' }),
  ).toEqual({
    value: 9007199254740991,
    token: '9007199254740991',
  });
  expect(() =>
    parseNumericToken('9007199254740992', { numericType: 'float', name: 'x' }),
  ).toThrow(NumericTokenError);
  expect(() =>
    parseNumericToken('1.0', { numericType: 'int', name: 'n' }),
  ).toThrow('integer token without a decimal or exponent');
  expect(() =>
    parseNumericToken('9007199254740992.0', { numericType: 'int', name: 'n' }),
  ).toThrow('n requires a finite safe integer');

  expect(
    readFlatJsonNumberTokens('{\n  "a\\"b" : 1.0 ,\t"\\u0078" : -0\n}'),
  ).toEqual([
    ['a"b', '1.0'],
    ['x', '-0'],
  ]);
  expect(
    readFlatJsonNumberTokens('{"inputs": {"k": 200e9, "m": 1}}', {
      wrapperKey: 'inputs',
    }),
  ).toEqual([
    ['k', '200e9'],
    ['m', '1'],
  ]);
  expect(readFlatJsonNumberTokens('{}')).toEqual([]);
  expect(() => readFlatJsonNumberTokens('{"x": true}')).toThrow(
    NumericTokenError,
  );
  expect(() => readFlatJsonNumberTokens('[]')).toThrow(NumericTokenError);
});

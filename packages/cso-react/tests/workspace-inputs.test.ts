import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, test } from 'vitest';
import { WorkspaceInputs } from '../src/workspace/CalculationWorkspace.tsx';
import {
  applyNumericInputOverrides,
  canCalculateInputValues,
  canonicalDefaultInputToken,
  defaultInputValues,
  formatBoundsHint,
  formatDefaultInputValue,
  formatNumericInputText,
  mergeReloadedInputValues,
  parseInputJsonToken,
  resolveInputBoundLimits,
} from '../src/workspace/inputs.ts';

test('WorkspaceInputs renders a native select for choice inputs and placeholder when empty', () => {
  const html = renderToStaticMarkup(
    createElement(WorkspaceInputs, {
      fields: [
        {
          name: 'grade',
          description: 'Steel grade',
          unit: '',
          numericType: 'int',
          choices: [
            { value: 235, label: 'S235' },
            { value: 355, label: 'S355' },
          ],
        },
        {
          name: 'factor',
          description: 'Factor',
          unit: '',
          numericType: 'float',
          choices: [{ value: 1 }, { value: 1.5 }],
        },
        {
          name: 'area',
          description: 'Area',
          unit: 'mm^2',
          numericType: 'float',
        },
      ],
      values: { grade: '', factor: '1.0', area: '10.0' },
      onEdit: () => {},
      onCalculate: () => {},
    }),
  );

  expect(html).toContain('<select id="input-grade" name="grade"');
  expect(html).toContain(
    '<option value="" disabled="" selected="">Select…</option>',
  );
  expect(html).toContain('<option value="235">S235</option>');
  expect(html).toContain('<option value="355">S355</option>');
  expect(html).toContain('<select id="input-factor" name="factor"');
  expect(html).toContain('<option value="1.0" selected="">1.0</option>');
  expect(html).toContain('<option value="1.5">1.5</option>');
  expect(html).not.toContain('id="input-area" name="area" data-slot="select"');
  expect(html).toContain('id="input-area"');
});

describe('shared workspace input helpers', () => {
  test('formats numeric text and default values consistently across int, float, and choice inputs', () => {
    expect(formatNumericInputText(-0, 'int')).toBe('0');
    expect(formatNumericInputText(-0, 'float')).toBe('-0.0');
    expect(formatNumericInputText(2, 'float')).toBe('2.0');
    expect(formatNumericInputText(1.5, 'float')).toBe('1.5');
    expect(formatNumericInputText(1e16, 'float')).toBe('1e+16');
    expect(formatNumericInputText(2, 'int')).toBe('2');

    expect(
      formatDefaultInputValue({
        numericType: 'float',
        default: 2,
        defaultNumericKind: 'int',
      }),
    ).toBe('2');
    expect(
      formatDefaultInputValue({
        numericType: 'float',
        default: 2,
        defaultNumericKind: 'int',
        choices: [{ value: 2 }],
      }),
    ).toBe('2.0');
    expect(
      canonicalDefaultInputToken({
        numericType: 'float',
        default: 2,
        defaultNumericKind: 'int',
        choices: [{ value: 2 }],
      }),
    ).toBe('2');
    expect(
      canonicalDefaultInputToken({
        numericType: 'float',
        default: -0,
        defaultNumericKind: 'float',
      }),
    ).toBe('-0.0');
    expect(
      canonicalDefaultInputToken({
        numericType: 'float',
        default: 1e21,
        defaultNumericKind: 'float',
      }),
    ).toBe('1e+21');
    expect(formatDefaultInputValue({ numericType: 'float' })).toBe('');

    const inputs = [
      { name: 'w', numericType: 'float' as const, default: 2 },
      { name: 'n', numericType: 'int' as const },
    ];
    expect(defaultInputValues(inputs)).toEqual({ w: '2.0', n: '' });
    expect(defaultInputValues(inputs, new Map([['n', '4']]))).toEqual({
      w: '2.0',
      n: '4',
    });
    expect(defaultInputValues(inputs, { w: '5.5' })).toEqual({
      w: '5.5',
      n: '',
    });
  });

  test('validates, merges reloaded values, and formats bounds hints/limits', () => {
    const inputs = [
      {
        name: 'width',
        numericType: 'float' as const,
        default: 2,
        bounds: { gt: 0, le: 10 },
      },
      {
        name: 'grade',
        numericType: 'int' as const,
        default: 235,
        choices: [{ value: 235 }, { value: 355 }],
      },
    ];

    expect(parseInputJsonToken(' -0 ', 'width', 'float')).toBe('-0.0');
    expect(parseInputJsonToken(' -0 ', 'grade', 'int')).toBe('0');
    expect(() => parseInputJsonToken('1.5', 'grade', 'int')).toThrow(
      /integer token/,
    );

    expect(
      mergeReloadedInputValues(inputs, { width: '5', grade: '355' }),
    ).toEqual({ width: '5', grade: '355' });
    expect(
      mergeReloadedInputValues(inputs, { width: '0', grade: '999' }),
    ).toEqual({ width: '2.0', grade: '235' });

    expect(canCalculateInputValues(inputs, { width: '5', grade: '355' })).toBe(
      true,
    );
    expect(canCalculateInputValues(inputs, { width: '11', grade: '355' })).toBe(
      false,
    );

    expect(formatBoundsHint({ gt: 0, le: 10 })).toBe('(0, 10]');
    expect(formatBoundsHint({ ge: -0 })).toBe('≥ 0');
    expect(formatBoundsHint({ lt: 5 })).toBe('< 5');
    expect(
      resolveInputBoundLimits({ numericType: 'int', bounds: { gt: 0, lt: 5 } }),
    ).toEqual({ min: '1', max: '4' });
    expect(
      resolveInputBoundLimits({
        numericType: 'float',
        bounds: { gt: 0, le: 5 },
      }),
    ).toEqual({ min: undefined, max: '5' });

    const applied = applyNumericInputOverrides(
      inputs,
      { width: '2.0', grade: '235' },
      { width: 6, grade: 355, unknown: 99 },
    );
    expect(applied).toEqual({
      values: { width: '6.0', grade: '355' },
      appliedCount: 2,
    });

    const rejected = applyNumericInputOverrides(
      inputs,
      { width: '2.0', grade: '235' },
      { width: 0, grade: 999 },
    );
    expect(rejected).toEqual({
      values: { width: '2.0', grade: '235' },
      appliedCount: 0,
    });
  });
});

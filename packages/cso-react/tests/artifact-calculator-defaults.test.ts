import { ArtifactPlanSchema, evaluateArtifactPlan } from '@cs-object/core';
import { createElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, test, vi } from 'vitest';

vi.mock('../src/workspace/CalculationWorkspace.tsx', async (importOriginal) => {
  const actual =
    await importOriginal<
      typeof import('../src/workspace/CalculationWorkspace.tsx')
    >();
  return {
    ...actual,
    CalculationWorkspace: ({
      panel,
    }: {
      panel: { content: ReactNode } | null;
    }) => panel?.content ?? null,
  };
});

import { ArtifactCalculator } from '../src/ArtifactCalculator.tsx';

function inputValues(html: string): Record<string, string> {
  const values: Record<string, string> = {};
  for (const match of html.matchAll(/<input\b[^>]*>/g)) {
    const tag = match[0];
    const name = /\bname="([^"]+)"/.exec(tag)?.[1];
    const value = /\bvalue="([^"]*)"/.exec(tag)?.[1];
    if (name !== undefined && value !== undefined) values[name] = value;
  }
  return values;
}

test('preserves float notation for integral float defaults and keeps integer defaults unchanged', () => {
  const plan = ArtifactPlanSchema.parse({
    version: 1,
    title: 'Float defaults',
    sectionTitle: 'Inputs',
    inputs: [
      {
        name: 'req',
        description: 'Required',
        glyph: 'r',
        unit: '',
        numericType: 'float',
      },
      {
        name: 'big',
        description: 'Big',
        glyph: 'B',
        unit: '',
        numericType: 'float',
        default: 1e16,
        defaultNumericKind: 'float',
      },
      {
        name: 'e_mod',
        description: 'Modulus',
        glyph: 'E',
        unit: 'Pa',
        numericType: 'float',
        default: 200e9,
        defaultNumericKind: 'float',
      },
      {
        name: 'nz',
        description: 'Negative zero',
        glyph: 'z',
        unit: '',
        numericType: 'float',
        default: -0,
        defaultNumericKind: 'float',
      },
      {
        name: 'two',
        description: 'Two',
        glyph: 't',
        unit: '',
        numericType: 'float',
        default: 2,
        defaultNumericKind: 'float',
      },
      {
        name: 'frac',
        description: 'Fraction',
        glyph: 'f',
        unit: '',
        numericType: 'float',
        default: 1.5,
        defaultNumericKind: 'float',
      },
      {
        name: 'inferred',
        description: 'Inferred float',
        glyph: 'i',
        unit: '',
        numericType: 'float',
        default: 4,
      },
      {
        name: 'mixed_int',
        description: 'Int default on float',
        glyph: 'm',
        unit: '',
        numericType: 'float',
        default: 2,
        defaultNumericKind: 'int',
      },
      {
        name: 'count',
        description: 'Count',
        glyph: 'n',
        unit: '',
        numericType: 'int',
        default: 2,
        defaultNumericKind: 'int',
      },
    ],
    items: [
      {
        kind: 'formula',
        name: 'sq',
        description: 'Squared modulus',
        glyph: 'S',
        unit: '',
        numericType: 'float',
        rootKey: 'k',
        nodes: [
          {
            key: 'k',
            mode: 'FUNCTION',
            functionId: 'fg.multiply',
            args: ['a', 'b'],
          },
          { key: 'a', mode: 'SYMBOL', name: 'e_mod' },
          { key: 'b', mode: 'SYMBOL', name: 'e_mod' },
        ],
      },
    ],
    outputs: [
      { name: 'sq', symbol: 'sq' },
      { name: 'big', symbol: 'big' },
      { name: 'nz', symbol: 'nz' },
      { name: 'two', symbol: 'two' },
      { name: 'count', symbol: 'count' },
    ],
  });

  const displayed = inputValues(
    renderToStaticMarkup(createElement(ArtifactCalculator, { plan })),
  );
  expect(displayed).toEqual({
    req: '',
    big: '1e+16',
    e_mod: '200000000000.0',
    nz: '-0.0',
    two: '2.0',
    frac: '1.5',
    inferred: '4.0',
    mixed_int: '2',
    count: '2',
  });

  const initial = evaluateArtifactPlan(plan, { req: '1.0' });
  const roundTrip = evaluateArtifactPlan(plan, { ...displayed, req: '1.0' });
  expect(initial.ok).toBe(true);
  expect(roundTrip.ok).toBe(true);
  if (initial.ok && roundTrip.ok) {
    expect(roundTrip.outputs).toEqual(initial.outputs);
    expect(roundTrip.outputs.big).toBe(1e16);
    expect(roundTrip.outputs.sq).toBe(4e22);
    expect(Object.is(roundTrip.outputs.nz, -0)).toBe(true);
  }

  const intResultPlan = ArtifactPlanSchema.parse({
    version: 1,
    title: 'Int result',
    sectionTitle: 'Check',
    inputs: [
      {
        name: 'two',
        description: 'Two',
        glyph: 't',
        unit: '',
        numericType: 'float',
        default: 2,
        defaultNumericKind: 'float',
      },
    ],
    items: [
      {
        kind: 'formula',
        name: 'next',
        description: 'Next',
        glyph: 'y',
        unit: '',
        numericType: 'int',
        rootKey: 'add',
        nodes: [
          {
            key: 'add',
            mode: 'FUNCTION',
            functionId: 'fg.add',
            args: ['a', 'b'],
          },
          { key: 'a', mode: 'SYMBOL', name: 'two' },
          { key: 'b', mode: 'LITERAL', value: 1, numericKind: 'int' },
        ],
      },
    ],
    outputs: [{ name: 'next', symbol: 'next' }],
  });
  expect(evaluateArtifactPlan(intResultPlan)).toMatchObject({ ok: false });
  expect(
    evaluateArtifactPlan(intResultPlan, { two: displayed.two }),
  ).toMatchObject({ ok: false });
});

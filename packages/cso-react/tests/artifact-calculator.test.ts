import { execFileSync } from 'node:child_process';
import { ArtifactPlanSchema } from '@cs-object/core';
import { ArtifactCalculator } from '@cs-object/react/artifact';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, test } from 'vitest';

test('the published report entry loads with React Server Component exports', () => {
  const script =
    "import {PreparedFormulaSheet} from '@cs-object/react'; process.stdout.write(typeof PreparedFormulaSheet);";
  const output = execFileSync(
    process.execPath,
    ['--conditions=react-server', '--input-type=module', '--eval', script],
    { cwd: new URL('..', import.meta.url), encoding: 'utf8' },
  );
  expect(output).toBe('function');
});

const example = {
  version: 1,
  title: 'Cut a length',
  sectionTitle: 'Cuts',
  inputs: [
    {
      name: 'length',
      description: 'Original length',
      glyph: 'L_{cut}',
      unit: 'm',
      numericType: 'float',
      default: 6,
    },
  ],
  items: [
    { kind: 'text', content: 'Allow no waste.' },
    {
      kind: 'formula',
      name: 'half',
      description: 'Half length',
      glyph: 'h',
      unit: 'm',
      numericType: 'float',
      rootKey: 'ratio',
      nodes: [
        {
          key: 'ratio',
          mode: 'FUNCTION',
          functionId: 'fg.divide',
          args: ['a', 'b'],
        },
        { key: 'a', mode: 'SYMBOL', name: 'length' },
        { key: 'b', mode: 'LITERAL', value: 2, numericKind: 'int' },
      ],
    },
  ],
  outputs: [{ name: 'cut_length', symbol: 'half' }],
};

test('renders authored text, editable input, symbolic and substituted MathML, and the public result', () => {
  const html = renderToStaticMarkup(
    createElement(ArtifactCalculator, {
      plan: ArtifactPlanSchema.parse(example),
    }),
  );
  expect(html).toContain('Allow no waste.');
  expect(html).toContain('name="length"');
  expect(html).toContain('<msub');
  expect(html.match(/<mfrac/g)).toHaveLength(2);
  expect(html).toContain('data-output="cut_length">3</output>');
  expect(html).toContain('Calculated in browser');
});
test('a missing required input leaves no result until a value is supplied', () => {
  const plan = ArtifactPlanSchema.parse(example);
  delete plan.inputs[0].default;
  const html = renderToStaticMarkup(
    createElement(ArtifactCalculator, { plan }),
  );
  expect(html).toContain('Enter a value for Original length.');
  expect(html).not.toContain('<output');
});

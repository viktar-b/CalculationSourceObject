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
      comment: 'Measured before cutting.',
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
      comment: 'Use equal pieces.',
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
        {
          key: 'b',
          mode: 'LITERAL',
          value: 2,
          numericKind: 'float',
          draft: '2.0',
        },
      ],
    },
  ],
  outputs: [{ name: 'cut_length', symbol: 'half' }],
};

test('renders the report sheet in authored order, including numbered input and formula rows', () => {
  const html = renderToStaticMarkup(
    createElement(ArtifactCalculator, {
      plan: ArtifactPlanSchema.parse(example),
    }),
  );
  expect(html).toContain('Allow no waste.');
  expect(html).toContain(
    '<details class="cso-artifact-controls"><summary>Edit inputs</summary>',
  );
  expect(html).toContain(
    '<header class="cso-document-header"><h1>Cut a length</h1>',
  );
  expect(html).toContain('class="cso-section-heading">Cuts</h2>');
  expect(html.indexOf('data-symbol-id="length"')).toBeLessThan(
    html.indexOf('Allow no waste.'),
  );
  expect(html.indexOf('Allow no waste.')).toBeLessThan(
    html.indexOf('data-symbol-id="half"'),
  );
  expect(html.match(/data-formula-sheet-item-index="true"/g)).toHaveLength(2);
  expect(html.match(/data-derivation="true"/g)).toHaveLength(1);
  expect(html).toContain('Measured before cutting.');
  expect(html).toContain('Use equal pieces.');
  expect(html).toContain('<mtext>2.0</mtext>');
  expect(html).toContain('name="length"');
  expect(html).toContain('<msub');
  expect(html.match(/<mfrac/g)).toHaveLength(2);
  expect(html).toContain('data-output="cut_length">3</output>');
  expect(html).toContain('Calculated in browser');
  expect(html).not.toContain('data-prepared-document');
});
test('a missing required input leaves no result until a value is supplied', () => {
  const plan = ArtifactPlanSchema.parse(example);
  delete plan.inputs[0].default;
  const html = renderToStaticMarkup(
    createElement(ArtifactCalculator, { plan }),
  );
  expect(html).toContain('Enter a value for Original length.');
  expect(html).toContain('<details class="cso-artifact-controls" open="">');
  expect(html).not.toContain('cso-symbol-row');
  expect(html).not.toContain('<output');
});

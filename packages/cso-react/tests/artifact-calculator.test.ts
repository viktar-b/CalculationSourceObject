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
  outputs: [
    { name: 'cut_length', symbol: 'half' },
    { name: 'half', symbol: 'half' },
  ],
};

test('renders the report sheet in authored order, including numbered input and formula rows', () => {
  const html = renderToStaticMarkup(
    createElement(ArtifactCalculator, {
      plan: ArtifactPlanSchema.parse(example),
    }),
  );
  expect(html).toContain('Allow no waste.');
  expect(html).toContain('cso-workspace-toolbar');
  expect(html).toContain('aria-expanded="false"');
  expect(html).toContain('>Inputs</button>');
  expect(html).toContain('cso-workspace-paper cso-artifact-report');
  expect(html).not.toContain('<dialog');
  expect(html).toContain(
    '<header class="cso-document-header"><h1>Cut a length</h1>',
  );
  expect(html).toContain(
    'data-section-depth="0" data-section-number="1"',
  );
  expect(html).toContain(
    'data-section-depth="0" data-section-number="2" class="cso-section-heading"><span class="cso-section-number">2</span> <span class="cso-section-title">Inputs</span></h2>',
  );
  expect(html).toContain(
    'data-section-depth="0" data-section-number="3" class="cso-section-heading"><span class="cso-section-number">3</span> <span class="cso-section-title">Calculations</span></h2>',
  );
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
  expect(html).toContain('<mn>2</mn>');
  expect(html).toContain('<msub');
  expect(html.match(/<mfrac/g)).toHaveLength(2);
  expect(html).toContain('data-output="cut_length">3</output>');
  expect(html).toContain('data-output="half">3</output>');
  expect(html).toContain('Returned as cut_length');
  expect(html.indexOf('data-symbol-id="half"')).toBeLessThan(
    html.indexOf('data-output="cut_length"'),
  );
  expect(html).not.toContain('<h2>Results</h2>');
  expect(html).toContain('Calculated in browser');
  expect(html).not.toContain('data-prepared-document');
});
test('a missing required input leaves no result until a value is supplied', () => {
  const plan = ArtifactPlanSchema.parse(example);
  delete plan.inputs[0].default;
  const html = renderToStaticMarkup(
    createElement(ArtifactCalculator, { plan }),
  );
  expect(html).toContain('aria-expanded="true"');
  expect(html).toContain('Calculate to preview the report.');
  expect(html).not.toContain('cso-symbol-row');
  expect(html).not.toContain('<output');
});
test('renders choice inputs as a vertical domain sub-row with a numeric value cell', () => {
  const plan = ArtifactPlanSchema.parse({
    ...example,
    inputs: [
      {
        ...example.inputs[0],
        numericType: 'int',
        default: 6,
        choices: [
          { value: 3, label: 'Short' },
          { value: 6, label: 'Standard' },
        ],
      },
    ],
  });
  const html = renderToStaticMarkup(createElement(ArtifactCalculator, { plan }));
  expect(html).not.toContain('cso-choice-pill');
  expect(html).toContain('class="cso-domain-sub"');
  expect(html).toContain('data-domain="choices"');
  expect(html).toContain(
    'class="cso-domain-choice cso-domain-choice--active" data-choice-value="6" data-choice-active="true"',
  );
  expect(html).toContain(
    'class="cso-domain-choice cso-domain-choice--dim" data-choice-value="3"',
  );
});
test('promotes leading literal constants and badges mid-body literal constants to match PreparedFormulaSheet', () => {
  const plan = ArtifactPlanSchema.parse({
    version: 1,
    title: 'Fabric allowance',
    sectionTitle: 'Fabric',
    inputs: [
      {
        name: 'width',
        description: 'Width',
        glyph: 'w',
        unit: 'm',
        numericType: 'float',
        default: 2,
      },
    ],
    items: [
      {
        kind: 'formula',
        name: 'density',
        description: 'Density',
        glyph: 'rho',
        unit: 'kg/m',
        numericType: 'float',
        rootKey: 'n1',
        nodes: [{ key: 'n1', mode: 'LITERAL', value: 1.5, numericKind: 'float' }],
      },
      {
        kind: 'formula',
        name: 'base',
        description: 'Base mass',
        glyph: 'm_{0}',
        unit: 'kg',
        numericType: 'float',
        rootKey: 'f1',
        nodes: [
          { key: 'f1', mode: 'FUNCTION', functionId: 'fg.multiply', args: ['a', 'b'] },
          { key: 'a', mode: 'SYMBOL', name: 'width' },
          { key: 'b', mode: 'SYMBOL', name: 'density' },
        ],
      },
      {
        kind: 'formula',
        name: 'allowance',
        description: 'Allowance',
        glyph: 'k_{fab}',
        unit: '1',
        comment: 'Allow for cutting waste.',
        numericType: 'float',
        rootKey: 'n2',
        nodes: [{ key: 'n2', mode: 'LITERAL', value: 0.25, numericKind: 'float' }],
      },
      {
        kind: 'formula',
        name: 'total',
        description: 'Total mass',
        glyph: 'm_{tot}',
        unit: 'kg',
        numericType: 'float',
        rootKey: 'f2',
        nodes: [
          { key: 'f2', mode: 'FUNCTION', functionId: 'fg.multiply', args: ['c', 'd'] },
          { key: 'c', mode: 'SYMBOL', name: 'base' },
          { key: 'd', mode: 'SYMBOL', name: 'allowance' },
        ],
      },
    ],
    outputs: [{ name: 'total', symbol: 'total' }],
  });
  const html = renderToStaticMarkup(createElement(ArtifactCalculator, { plan }));
  expect(html).toContain(
    'data-section-depth="0" data-section-number="3" data-constants-band="true" class="cso-section-heading"><span class="cso-section-number">3</span> <span class="cso-section-title">Constants</span><span class="cso-section-note">Fixed basis (non-input)</span></h2>',
  );
  expect(html).toContain(
    'data-section-depth="0" data-section-number="4" class="cso-section-heading"><span class="cso-section-number">4</span> <span class="cso-section-title">Calculations</span></h2>',
  );
  expect((html.match(/class="cso-constant-badge"/g) ?? []).length).toBe(1);
  expect(html).toContain('>Const<');
});

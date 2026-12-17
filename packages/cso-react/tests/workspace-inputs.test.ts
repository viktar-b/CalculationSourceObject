import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, test } from 'vitest';
import { WorkspaceInputs } from '../src/workspace/CalculationWorkspace.tsx';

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
  expect(html).toContain('<option value="" disabled="" selected="">Select…</option>');
  expect(html).toContain('<option value="235">S235</option>');
  expect(html).toContain('<option value="355">S355</option>');
  expect(html).toContain('<select id="input-factor" name="factor"');
  expect(html).toContain('<option value="1.0" selected="">1.0</option>');
  expect(html).toContain('<option value="1.5">1.5</option>');
  expect(html).not.toContain('id="input-area" name="area" data-slot="select"');
  expect(html).toContain('id="input-area"');
});

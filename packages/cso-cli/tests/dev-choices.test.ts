import { describe, expect, it } from 'vitest';
import { HttpError } from '../src/dev-errors.ts';
import { parseDevInputRequest } from '../src/dev-server.ts';
import { devPage } from '../src/dev-ui.ts';

describe('dev server choice inputs', () => {
  const definition = {
    inputs: [
      {
        name: 'grade',
        numericType: 'int' as const,
        glyph: 'g_{st}',
        description: 'Steel grade',
        unit: '',
        default: 355,
        defaultNumericKind: 'int' as const,
        choices: [
          { value: 235, label: 'S235' },
          { value: 355, label: 'S355' },
        ],
      },
      {
        name: 'factor',
        numericType: 'float' as const,
        glyph: 'k_{f}',
        description: 'Factor',
        unit: '',
        choices: [{ value: 1.0 }, { value: 1.5 }],
      },
    ],
  };

  it('accepts declared choices and rejects out-of-domain values with HTTP 400', () => {
    const ok = parseDevInputRequest(
      '{"inputs":{"grade":235,"factor":1.0}}',
      definition,
    );
    expect(ok.inputs).toEqual({ grade: 235, factor: 1 });
    expect(ok.inputTokens).toEqual({ grade: '235', factor: '1.0' });

    try {
      parseDevInputRequest('{"inputs":{"grade":275,"factor":1.0}}', definition);
      expect.fail('Expected HttpError');
    } catch (error) {
      expect(error).toBeInstanceOf(HttpError);
      expect((error as HttpError).status).toBe(400);
      expect((error as HttpError).message).toContain('235 (S235)');
    }
  });

  it('includes select styling, query selector, and change listener in devPage', () => {
    expect(devPage.html).toContain('input,select{');
    expect(devPage.script).toContain("querySelectorAll('input,select')");
    expect(devPage.script).toContain("addEventListener('change', invalidate)");
  });
});

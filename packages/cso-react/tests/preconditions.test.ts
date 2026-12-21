import { PreparedDocumentSchema } from '@cs-object/core';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, test } from 'vitest';
import {
  ConstraintConditionView,
  isPreconditionId,
  isPreconditionItem,
  parsePreconditionText,
} from '../src/formula-sheet/ConstraintConditionView.tsx';

describe('precondition ID and text parsing', () => {
  test('recognizes plain and JSON-tuple precondition IDs', () => {
    expect(isPreconditionId('input-precondition-10')).toBe(true);
    expect(
      isPreconditionId(JSON.stringify(['text', 'root', 'input-precondition-4'])),
    ).toBe(true);
    expect(
      isPreconditionId(
        JSON.stringify(['text', 'child', 'nested', 'input-precondition-99']),
      ),
    ).toBe(true);

    expect(isPreconditionId('note-1')).toBe(false);
    expect(isPreconditionId('["text","root","note-1"]')).toBe(false);
    expect(isPreconditionId('[]')).toBe(false);
    expect(isPreconditionId('[123]')).toBe(false);
    expect(isPreconditionId('[invalid-json')).toBe(false);
    expect(isPreconditionId('{"id":"input-precondition-1"}')).toBe(false);
  });

  test('parses precondition text linearly without regex backtracking', () => {
    expect(
      parsePreconditionText(
        'Input requirement: Web must clear fillets. Condition: b_p >= 2 * t_w',
      ),
    ).toEqual({
      message: 'Web must clear fillets.',
      condition: 'b_p >= 2 * t_w',
    });

    expect(parsePreconditionText('Input requirement: Condition: x > 0')).toEqual(
      {
        message: '',
        condition: 'x > 0',
      },
    );

    expect(
      parsePreconditionText(
        'Input requirement: Keep ordering. Condition: a < b and Condition: ignored',
      ),
    ).toEqual({
      message: 'Keep ordering.',
      condition: 'a < b and Condition: ignored',
    });

    expect(parsePreconditionText('Regular note. Condition: x > 0')).toBeUndefined();
    expect(
      parsePreconditionText('Input requirement: Missing condition marker.'),
    ).toBeUndefined();
    expect(
      parsePreconditionText('Input requirement: Empty condition. Condition:   '),
    ).toBeUndefined();

    // Linear-time guard for long inputs lacking the Condition: marker.
    const longInput = `Input requirement: ${'a '.repeat(25_000)}`;
    const start = performance.now();
    expect(parsePreconditionText(longInput)).toBeUndefined();
    expect(performance.now() - start).toBeLessThan(100);
  });

  test('matches only text PreparedDocumentItems with precondition IDs and valid content', () => {
    const doc = PreparedDocumentSchema.parse({
      documentVersion: '2',
      title: 'Precondition items',
      source: {
        kind: 'legacy',
        fixtureId: 'precond',
        fixtureSha256: 'a'.repeat(64),
      },
      context: [],
      rootSectionIds: ['root'],
      sections: [
        {
          id: 'root',
          title: 'Root',
          sourcePlacementId: 'sec-root',
          context: [],
          items: [
            {
              kind: 'text',
              id: 'input-precondition-1',
              sourcePlacementId: 'p-1',
              context: [],
              text: {
                content: 'Input requirement: Positive span. Condition: L > 0',
              },
            },
            {
              kind: 'text',
              id: 'note-1',
              sourcePlacementId: 'p-2',
              context: [],
              text: {
                content: 'Input requirement: Not a precondition ID. Condition: L > 0',
              },
            },
            {
              kind: 'text',
              id: 'input-precondition-2',
              sourcePlacementId: 'p-3',
              context: [],
              text: {
                content: 'Plain note with precondition ID.',
              },
            },
            {
              kind: 'symbol',
              sourcePlacementId: 'p-4',
              context: [],
              operands: [],
              symbol: {
                id: 'L',
                glyph: 'L',
                description: 'Span',
                unit: 'm',
                valueTree: {
                  rootKey: 'v',
                  result: { kind: 'number', value: 5 },
                  nodes: [
                    {
                      key: 'v',
                      mode: 'LITERAL',
                      literal: { kind: 'number', value: 5 },
                    },
                  ],
                },
              },
            },
          ],
        },
      ],
      detachedSymbols: [],
      assets: [],
      historicalReviews: [],
    });

    const items = doc.sections[0].items;
    expect(isPreconditionItem(items[0])).toEqual({
      message: 'Positive span.',
      condition: 'L > 0',
    });
    expect(isPreconditionItem(items[1])).toBeUndefined();
    expect(isPreconditionItem(items[2])).toBeUndefined();
    expect(isPreconditionItem(items[3])).toBeUndefined();
  });
});

describe('ConstraintConditionView MathML rendering', () => {
  test('renders multi-char operators, single-char operators, and boolean keywords', () => {
    const html = renderToStaticMarkup(
      createElement(ConstraintConditionView, {
        condition:
          'b_p >= 2 * t_w and not (h - 2*r <= 0 or a != b and c == d and x**2 // 3 > 1)',
      }),
    );

    expect(html).toContain('<mo>≥</mo>');
    expect(html).toContain('<mo>·</mo>');
    expect(html).toContain('<mo>−</mo>');
    expect(html).toContain('<mo>≤</mo>');
    expect(html).toContain('<mo>≠</mo>');
    expect(html).toContain('<mo>=</mo>');
    expect(html).toContain('<mo>^</mo>');
    expect(html).toContain('<mo>//</mo>');
    expect(html).toContain('<span class="cso-constraint-kw">and</span>');
    expect(html).toContain('<span class="cso-constraint-kw">not</span>');
    expect(html).toContain('<span class="cso-constraint-kw">or</span>');
  });

  test('does not split identifiers starting with boolean keywords', () => {
    const html = renderToStaticMarkup(
      createElement(ConstraintConditionView, {
        condition: 'order_1 > notation_0 and android >= 1',
      }),
    );

    expect(html.match(/cso-constraint-kw/g)).toHaveLength(1);
    expect(html).toContain('order');
    expect(html).toContain('notation');
    expect(html).toContain('android');
  });

  test('renders scientific notation, overbarred Greek subscripts, comma subscripts, and fallback glyphs', () => {
    const html = renderToStaticMarkup(
      createElement(ConstraintConditionView, {
        condition: "λ\u0304_rel < 1.5e-3 and t_w,min <= 2.5E+6 and A' > 0 @",
      }),
    );

    expect(html).toContain('cso-overbar-rule');
    expect(html).toContain('<msub>');
    expect(html).toContain('rel');
    expect(html).toContain('w,min');
    expect(html).toContain('<msup>');
    expect(html).toContain('<mn>10</mn>');
    expect(html).toContain('<mtext>@</mtext>');
  });
});

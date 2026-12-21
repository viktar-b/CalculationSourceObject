import { type PreparedDocument, PreparedDocumentSchema } from '@cs-object/core';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, test } from 'vitest';
import { PreparedFormulaSheet } from '../src/PreparedFormulaSheet.tsx';

function buildStandaloneDocument(options: {
  checkValue: boolean;
  applicableValue: boolean;
}): PreparedDocument {
  const { checkValue, applicableValue } = options;
  const reasons = applicableValue
    ? undefined
    : ['Slenderness does not exceed 3.0'];
  return PreparedDocumentSchema.parse({
    documentVersion: '2',
    title: 'Standalone beam check',
    source: {
      kind: 'legacy',
      fixtureId: 'standalone-beam-check',
      fixtureSha256: 'b'.repeat(64),
    },
    context: [],
    rootSectionIds: ['sec-root'],
    sections: [
      {
        id: 'sec-root',
        title: 'Beam check',
        sourcePlacementId: '["sec-root","heading"]',
        context: [],
        engineeringChecks: [
          {
            id: 'util-limit',
            explanation: 'Utilization does not exceed 1.0',
            predicateText: 'u_{util} <= 1.0',
            value: checkValue,
            ...(reasons ? { reasons } : {}),
          },
        ],
        applicabilityNotes: [
          {
            id: 'slenderness-limit',
            explanation: 'Slenderness does not exceed 3.0',
            predicateText: '\\lambda_{LT} <= 3.0',
            value: applicableValue,
          },
        ],
        items: [
          {
            kind: 'symbol',
            sourcePlacementId: '["sec-root",0]',
            context: [],
            operands: [],
            ...(reasons
              ? {
                  applicability: {
                    state: 'not-applicable' as const,
                    reasons,
                  },
                }
              : {}),
            symbol: {
              id: 'sym-util',
              glyph: 'u_{util}',
              description: 'Utilization ratio',
              unit: '',
              valueTree: {
                rootKey: 'n1',
                result: {
                  kind: 'number',
                  value: checkValue ? 0.8 : 1.2,
                  numericKind: 'float',
                },
                nodes: [
                  {
                    key: 'n1',
                    mode: 'LITERAL',
                    literal: {
                      kind: 'number',
                      value: checkValue ? 0.8 : 1.2,
                      numericKind: 'float',
                    },
                  },
                ],
              },
            },
          },
        ],
      },
    ],
    detachedSymbols: [],
    outputSymbolIds: ['sym-util'],
    assets: [],
    historicalReviews: [],
  });
}

describe('standalone root-level check() and applicable() rendering', () => {
  test('renders Pass check and Applicable badge with MathML notation for braced and Greek glyphs', () => {
    const html = renderToStaticMarkup(
      createElement(PreparedFormulaSheet, {
        document: buildStandaloneDocument({
          checkValue: true,
          applicableValue: true,
        }),
      }),
    );

    expect(html).toContain('data-check="util-limit"');
    expect(html).toContain('data-check-result="pass"');
    expect(html).toContain('cso-status-badge--pass');
    expect(html).toContain('Pass');
    expect(html).toContain('Utilization does not exceed 1.0');

    expect(html).toContain('data-applicability="slenderness-limit"');
    expect(html).toContain('data-applicability-result="applicable"');
    expect(html).toContain('cso-status-badge--applicable');
    expect(html).toContain('Applicable');
    expect(html).toContain('Slenderness does not exceed 3.0');

    // Braced subscripts and Greek notation render as MathML rather than raw braces/backslashes.
    expect(html).toContain('<msub>');
    expect(html).toContain('λ');
    expect(html).not.toContain('<mtext>{</mtext>');
    expect(html).not.toContain('<mtext>\\</mtext>');
  });

  test('renders Fail check beside the unchanged numeric value', () => {
    const html = renderToStaticMarkup(
      createElement(PreparedFormulaSheet, {
        document: buildStandaloneDocument({
          checkValue: false,
          applicableValue: true,
        }),
      }),
    );

    expect(html).toContain('data-check="util-limit"');
    expect(html).toContain('data-check-result="fail"');
    expect(html).toContain('cso-status-badge--fail');
    expect(html).toContain('Fail');
    expect(html).toContain('1.2');
  });

  test('renders Not applicable on the applicability note, dependent check, and affected symbol', () => {
    const html = renderToStaticMarkup(
      createElement(PreparedFormulaSheet, {
        document: buildStandaloneDocument({
          checkValue: true,
          applicableValue: false,
        }),
      }),
    );

    expect(html).toContain('data-check="util-limit"');
    expect(html).toContain('data-check-result="not-applicable"');
    expect(html).toContain('data-applicability="slenderness-limit"');
    expect(html).toContain('data-applicability-result="not-applicable"');
    expect(html).toContain('data-applicability="not-applicable"');
    expect(html).toContain('Not applicable. Slenderness does not exceed 3.0');
    expect(html).toContain('0.8');
  });
});

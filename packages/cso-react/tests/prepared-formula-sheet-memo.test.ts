import {
  DocumentPreparationError as CoreDocumentPreparationError,
  PreparedDocumentSchema,
  prepareExecutionDocument as corePrepareExecutionDocument,
  prepareLegacyDocument as corePrepareLegacyDocument,
  type PreparedDocument,
} from '@cs-object/core';
import {
  DocumentPreparationError as ReactDocumentPreparationError,
  PreparedFormulaSheet,
  prepareExecutionDocument as reactPrepareExecutionDocument,
  prepareLegacyDocument as reactPrepareLegacyDocument,
} from '@cs-object/react';
import { createElement, StrictMode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, test } from 'vitest';

const hash = 'b'.repeat(64);

const buildPreparedDoc = (
  options: {
    readonly withExternalFooter?: boolean;
    readonly trailingKind?: 'symbol' | 'text' | 'constraints' | 'nested';
  } = {},
): PreparedDocument => {
  const withExternalFooter = options.withExternalFooter ?? false;
  const trailingKind = options.trailingKind ?? 'symbol';
  const baseSectionItems: PreparedDocument['sections'][number]['items'] = [
    {
      kind: 'symbol',
      sourcePlacementId: 'p-x',
      context: [],
      operands: [],
      symbol: {
        id: 'x',
        glyph: 'x',
        description: 'Input x',
        unit: 'm',
        valueTree: {
          rootKey: 'v',
          result: { kind: 'number', value: 3, numericKind: 'int' },
          nodes: [
            {
              key: 'v',
              mode: 'LITERAL',
              literal: { kind: 'number', value: 3, numericKind: 'int' },
            },
          ],
        },
      },
    },
    {
      kind: 'symbolRef',
      id: 'x',
      sourcePlacementId: 'p-x-ref',
      context: [],
      operands: [],
    },
  ];
  if (trailingKind === 'text') {
    baseSectionItems.push({
      kind: 'text',
      id: 'note-1',
      sourcePlacementId: 'p-note',
      context: [],
      text: { content: 'Trailing note.' },
    });
  } else if (trailingKind === 'constraints') {
    baseSectionItems.push({
      kind: 'text',
      id: 'input-precondition-0',
      sourcePlacementId: 'p-precond',
      context: [],
      text: { content: 'Input requirement: Positive span. Condition: x > 0' },
    });
  } else if (trailingKind === 'nested') {
    baseSectionItems.push({
      kind: 'section',
      id: 'child',
      sourcePlacementId: 'p-child',
      context: [],
    });
  }

  const sections: PreparedDocument['sections'] = [
    {
      id: 'root',
      title: 'Root Section',
      sourcePlacementId: 'p-root',
      context: [],
      items: baseSectionItems,
    },
    ...(trailingKind === 'nested'
      ? [
          {
            id: 'child',
            title: 'Child Section',
            sourcePlacementId: 'p-child-head',
            context: [],
            items: [
              {
                kind: 'text' as const,
                id: 'child-note',
                sourcePlacementId: 'p-child-note',
                context: [],
                text: { content: 'Nested trailing note.' },
              },
            ],
          },
        ]
      : []),
  ];

  const source = withExternalFooter
    ? {
        kind: 'execution' as const,
        entryModuleId: 'calc.cso.py',
        entrySourceHash: hash,
        sourceClosureHash: hash,
        function: 'calc',
        resolvedInputs: { x: 3 },
        resolvedInputKinds: { x: 'int' as const },
        captureHash: hash,
        runId: '11111111-1111-4111-8111-111111111111',
      }
    : {
        kind: 'legacy' as const,
        fixtureId: 'prepared-memo-test',
        fixtureSha256: hash,
      };

  const verification = withExternalFooter
    ? {
        verificationVersion: '2' as const,
        executionBinding: {
          entryModuleId: 'calc.cso.py',
          entrySourceHash: hash,
          sourceClosureHash: hash,
          function: 'calc',
          resolvedInputs: { x: 3 },
          resolvedInputKinds: { x: 'int' as const },
          captureHash: hash,
          runId: '11111111-1111-4111-8111-111111111111',
        },
        externalCoverage: {
          calls: 0,
          results: 0,
          algorithmVerification: 'excluded' as const,
        },
        externalReferenceCoverage: {
          status: 'not_applicable' as const,
          checked: [],
          uncovered: [],
        },
        ok: true,
        numericPolicy: {
          policy: 'scale-aware-typed-v1' as const,
          absoluteTolerance: 0 as const,
          relativeTolerance: 1e-12 as const,
          numberDomain: 'finite-real-typed-safe-integer' as const,
          exactIntegerPair: true as const,
          signedZeroEqual: true as const,
          cancellationScale: 'additive-operand-magnitude' as const,
        },
        checks: {
          executionValidity: { status: 'passed' as const },
          inputConsistency: {
            status: 'passed' as const,
            counts: { checked: 1, passed: 1, failed: 0 },
          },
          constantConsistency: {
            status: 'not_applicable' as const,
            counts: { checked: 0, passed: 0, failed: 0 },
          },
          formulaConsistency: {
            status: 'not_applicable' as const,
            counts: { checked: 0, passed: 0, failed: 0 },
          },
          externalResultConsistency: {
            status: 'not_applicable' as const,
            counts: { checked: 0, passed: 0, failed: 0 },
          },
          sourceToDocumentConsistency: { status: 'passed' as const },
          independentReferenceAgreement: {
            status: 'not_applicable' as const,
            counts: { checked: 0, passed: 0, failed: 0 },
          },
        },
        diagnostics: [],
      }
    : undefined;

  return PreparedDocumentSchema.parse({
    documentVersion: '2',
    title: 'Memo & Pre-Pass Test',
    source,
    ...(verification ? { verification } : {}),
    context: [],
    rootSectionIds: ['root'],
    sections: withExternalFooter
      ? sections.map((section) => ({
          ...section,
          localId: section.id,
          invocationId: 'root',
          location: {
            moduleId: 'calc.cso.py',
            start: { line: 1, column: 0 },
            end: { line: 1, column: 10 },
          },
          id: JSON.stringify(['section', 'root', section.id]),
          items: section.items.map((item) => {
            const loc = {
              moduleId: 'calc.cso.py',
              start: { line: 2, column: 0 },
              end: { line: 2, column: 10 },
            };
            if (item.kind === 'symbol') {
              const id = JSON.stringify(['symbol', 'root', item.symbol.id]);
              return {
                ...item,
                localId: item.symbol.id,
                invocationId: 'root',
                location: loc,
                symbol: { ...item.symbol, id },
              };
            }
            if (item.kind === 'symbolRef') {
              return {
                ...item,
                id: JSON.stringify(['symbol', 'root', item.id]),
                localId: item.id,
                invocationId: 'root',
                location: loc,
              };
            }
            if (item.kind === 'section') {
              return {
                ...item,
                id: JSON.stringify(['section', 'root', item.id]),
                localId: item.id,
                invocationId: 'root',
                location: loc,
              };
            }
            return {
              ...item,
              id: JSON.stringify([item.kind, 'root', item.id]),
              localId: item.id,
              invocationId: 'root',
              location: loc,
            };
          }),
        }))
      : sections,
    ...(withExternalFooter
      ? { rootSectionIds: [JSON.stringify(['section', 'root', 'root'])] }
      : {}),
    detachedSymbols: [],
    outputSymbolIds: [
      withExternalFooter ? JSON.stringify(['symbol', 'root', 'x']) : 'x',
    ],
    assets: [],
    historicalReviews: [],
  });
};

describe('@cs-object/react preparation compatibility & PreparedFormulaSheet pre-pass', () => {
  test('re-exports exact core preparation symbols and DocumentPreparationError identity', () => {
    expect(reactPrepareExecutionDocument).toBe(corePrepareExecutionDocument);
    expect(reactPrepareLegacyDocument).toBe(corePrepareLegacyDocument);
    expect(ReactDocumentPreparationError).toBe(CoreDocumentPreparationError);

    const error = new CoreDocumentPreparationError([
      { code: 'TEST_ERR', message: 'Boom', stage: 'document' },
    ]);
    expect(error).toBeInstanceOf(ReactDocumentPreparationError);
    expect(error).toBeInstanceOf(CoreDocumentPreparationError);
  });

  test('produces deterministic step numbering and anchors under StrictMode without render-time mutations', () => {
    const document = buildPreparedDoc();
    const normal = renderToStaticMarkup(
      createElement(PreparedFormulaSheet, { document }),
    );
    const strict = renderToStaticMarkup(
      createElement(
        StrictMode,
        null,
        createElement(PreparedFormulaSheet, { document }),
      ),
    );
    expect(strict).toBe(normal);
    expect(normal).toContain('href="#cso-step-1">Step 1</a>');
    expect(normal.match(/id="cso-step-1"/g)).toHaveLength(1);
    expect(normal).not.toContain('id="cso-step-2"');
  });

  test.each(['symbol', 'text', 'constraints', 'nested'] as const)(
    'keeps footer attached cleanly for trailing %s placement',
    (trailingKind) => {
      const document = buildPreparedDoc({
        withExternalFooter: true,
        trailingKind,
      });
      const html = renderToStaticMarkup(
        createElement(PreparedFormulaSheet, { document }),
      );
      expect(html.match(/class="cso-keep-with-footer"/g)).toHaveLength(1);
      expect(html.match(/class="cso-evidence-note"/g)).toHaveLength(1);
    },
  );

  test('renders standalone footer when trailing section has no attachable leaf', () => {
    const document = buildPreparedDoc({ withExternalFooter: true });
    document.sections[0].items = [];
    document.outputSymbolIds = [];
    const html = renderToStaticMarkup(
      createElement(PreparedFormulaSheet, { document }),
    );
    expect(html).not.toContain('class="cso-keep-with-footer"');
    expect(html.match(/class="cso-evidence-note"/g)).toHaveLength(1);
  });

  test('continues to reject mutated or invalid PreparedDocument props', () => {
    const document = buildPreparedDoc();
    document.rootSectionIds = ['missing-section'];
    expect(() =>
      renderToStaticMarkup(createElement(PreparedFormulaSheet, { document })),
    ).toThrow();
  });
});

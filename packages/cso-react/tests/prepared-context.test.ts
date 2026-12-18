import { createHash } from 'node:crypto';
import {
  CalculationSourceObjectSchema,
  type ExecutionPayload,
  PreparedDocumentSchema,
  sourceClosureHash,
} from '@cs-object/core';
import {
  PreparedFormulaSheet,
  prepareExecutionDocument,
  prepareLegacyDocument,
} from '@cs-object/react';
import React, { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, test } from 'vitest';

Object.assign(globalThis, { React });
const source = () =>
  CalculationSourceObjectSchema.parse({
    schemaVersion: '1.0.0',
    title: 'Context selection',
    source: {
      id: 'context',
      metadata: {
        purpose: 'Check a repeated calculation',
        assumptions: [
          null,
          '',
          { approvedBy: 'Historical approval' },
          false,
          0,
          { 'path/~': 'Escaped key' },
        ],
      },
    },
    rootSectionIds: ['root'],
    sections: [
      {
        id: 'root',
        title: 'Calculation',
        metadata: { limitations: 'Root qualification' },
        items: [
          {
            kind: 'symbol',
            symbol: {
              id: 'result',
              glyph: 'r',
              metadata: { description: 'Shared definition' },
              valueTree: {
                rootKey: 'active',
                nodes: [
                  { key: 'active', mode: 'SYMBOL', symbol: { id: 'width' } },
                  { key: 'unused', mode: 'SYMBOL', symbol: { id: 'archive' } },
                ],
                result: { kind: 'number', value: 2 },
              },
            },
            metadata: { explanation: 'First placement' },
          },
          {
            kind: 'section',
            id: 'child',
            metadata: { explanation: 'Child placement' },
          },
          {
            kind: 'symbolRef',
            id: 'result',
            metadata: { explanation: 'Second placement' },
          },
          {
            kind: 'text',
            id: 'note',
            metadata: { note: 'Text placement' },
            text: { content: 'A note', metadata: { credit: 'Text credit' } },
          },
        ],
      },
      {
        id: 'child',
        title: 'Details',
        metadata: { assumptions: ['Child assumption'] },
        items: [],
      },
    ],
    detachedItems: [
      {
        kind: 'symbol',
        symbol: {
          id: 'width',
          glyph: 'w',
          description: 'Design width',
          unit: 'mm',
          metadata: {
            limitations: 'Uniform widths only',
            approvedBy: 'Hidden review',
          },
          valueTree: {
            rootKey: 'active',
            nodes: [{ key: 'active', mode: 'SYMBOL', symbol: { id: 'basis' } }],
            result: { kind: 'number', value: 2 },
          },
        },
      },
      {
        kind: 'symbol',
        symbol: {
          id: 'basis',
          glyph: 'b',
          description: 'Reference width',
          valueTree: {
            rootKey: 'n',
            nodes: [
              {
                key: 'n',
                mode: 'LITERAL',
                literal: { kind: 'number', value: 2 },
              },
            ],
            result: { kind: 'number', value: 2 },
          },
        },
      },
      {
        kind: 'symbol',
        symbol: {
          id: 'archive',
          glyph: 'a',
          description: 'Inactive archive',
          valueTree: {
            rootKey: 'n',
            nodes: [
              {
                key: 'n',
                mode: 'LITERAL',
                literal: { kind: 'number', value: 2 },
              },
            ],
            result: { kind: 'number', value: 2 },
          },
        },
      },
    ],
  });
const prepare = (cso = source()) =>
  prepareLegacyDocument({
    cso,
    fixtureId: 'synthetic-context',
    fixtureSha256: 'a'.repeat(64),
    assets: [],
    manifest: { manifestVersion: '1', entries: [] },
    historicalReviews: [
      {
        scope: 'historical',
        originalSource: {
          id: 'older',
          sha256: 'a'.repeat(64),
          format: 'synthetic',
        },
        attribution: 'Historical only',
        originalFields: {
          source: { metadata: { purpose: 'Wrong historical purpose' } },
        },
      },
    ],
  });
const render = (document: ReturnType<typeof prepare>) =>
  renderToStaticMarkup(createElement(PreparedFormulaSheet, { document }));

describe('prepared engineering context', () => {
  test('can omit source details without changing the calculation body', () => {
    const document = prepare();
    const full = render(document);
    const compact = renderToStaticMarkup(
      createElement(PreparedFormulaSheet, {
        document,
        showSourceDetails: false,
      }),
    );
    expect(full).toContain(
      'Preview only. Numerical agreement has not been verified.',
    );
    expect(compact).not.toContain(
      'Preview only. Numerical agreement has not been verified.',
    );
    expect(compact.slice(compact.indexOf('</header>'))).toBe(
      full.slice(full.indexOf('</header>')),
    );
  });
  test('places shared definitions, local context and transitive unplaced operands together', () => {
    const cso = source();
    const before = structuredClone(cso);
    const document = prepare(cso);
    expect(cso).toEqual(before);
    const [first, child, repeated, text] = document.sections[0].items;
    expect(first.context.map((field) => field.value)).toEqual([
      {
        kind: 'text',
        value: 'Shared definition',
        path: '/sections/0/items/0/symbol/metadata/description',
      },
      {
        kind: 'text',
        value: 'First placement',
        path: '/sections/0/items/0/contextSource/metadata/explanation',
      },
    ]);
    expect(repeated.context.map((field) => field.value)).toContainEqual({
      kind: 'text',
      value: 'Second placement',
      path: '/sections/0/items/2/contextSource/metadata/explanation',
    });
    expect(child.context[0].label).toBe('Explanation');
    expect(text.context.map((field) => field.label)).toEqual([
      'Note',
      'Credit',
    ]);
    if (first.kind !== 'symbol' || repeated.kind !== 'symbolRef') {
      throw new Error('Expected symbol placements');
    }
    expect(first.operands.map((operand) => operand.symbolId)).toEqual([
      'width',
      'basis',
    ]);
    expect(repeated.operands).toEqual(first.operands);
    const html = render(document);
    expect(html.match(/Uniform widths only/g)).toHaveLength(2);
    expect(html).toContain('Child assumption');
    for (const hidden of [
      'Hidden review',
      'Inactive archive',
      'Historical approval',
      'Wrong historical purpose',
    ]) {
      expect(html).not.toContain(hidden);
    }
  });

  test('keeps exact HTML after serialization and history removal, replacement or reordering', () => {
    const document = prepare();
    const html = render(document);
    const roundTrip = PreparedDocumentSchema.parse(
      JSON.parse(JSON.stringify(document)),
    );
    expect(render(roundTrip)).toBe(html);
    for (const history of [
      [],
      [...document.historicalReviews].reverse(),
      document.historicalReviews.slice(1),
    ]) {
      expect(render({ ...roundTrip, historicalReviews: history })).toBe(html);
    }
  });

  test('retains original array positions, escaped keys, false and zero in selected source pointers', () => {
    const document = prepare();
    const html = render(document);
    expect(html).toContain(
      'data-engineering-value="/sourceMetadata/assumptions/3">false',
    );
    expect(html).toContain(
      'data-engineering-value="/sourceMetadata/assumptions/4">0',
    );
    expect(html).toContain(
      'data-engineering-value="/sourceMetadata/assumptions/5/path~1~0">Escaped key',
    );
    expect(document.sourceMetadata?.assumptions).toEqual(
      source().source.metadata?.assumptions,
    );
  });

  test('rejects stale source pointers, changed displayed values and historical-review pointers', () => {
    for (const change of [
      (document: ReturnType<typeof prepare>) => {
        document.sourceMetadata = {
          ...document.sourceMetadata,
          purpose: 'Changed source',
        };
      },
      (document: ReturnType<typeof prepare>) => {
        document.context[0].value = {
          kind: 'text',
          value: 'Wrong value',
          path: '/sourceMetadata/purpose',
        };
      },
      (document: ReturnType<typeof prepare>) => {
        document.context[0].path = '/sourceMetadata/missing';
      },
      (document: ReturnType<typeof prepare>) => {
        document.context[0].path =
          '/historicalReviews/0/originalFields/source/metadata/purpose';
      },
    ]) {
      const document = prepare();
      change(document);
      expect(PreparedDocumentSchema.safeParse(document).success).toBe(false);
      expect(() => render(document)).toThrow();
    }
  });

  test('reprepares operand context when an operand receives its own placement', () => {
    const cso = source();
    cso.sections[0].items.push({ kind: 'symbolRef', id: 'basis' });
    const document = prepare(cso);
    const first = document.sections[0].items[0];
    if (first.kind !== 'symbol') {
      throw new Error('Expected formula');
    }
    expect(first.operands.map((operand) => operand.symbolId)).toEqual([
      'width',
    ]);
    expect(render(document).match(/Reference width/g)).toHaveLength(1);
  });

  test('rejects old documents and incomplete context instead of silently reconstructing it', () => {
    const document = prepare();
    expect(
      PreparedDocumentSchema.safeParse({ ...document, documentVersion: '1' })
        .success,
    ).toBe(false);
    expect(
      PreparedDocumentSchema.safeParse({ ...document, context: undefined })
        .success,
    ).toBe(false);
    const first = document.sections[0].items[0];
    if (first.kind !== 'symbol') {
      throw new Error('Expected formula');
    }
    first.operands.push({ symbolId: 'missing', context: [] });
    expect(PreparedDocumentSchema.safeParse(document).success).toBe(false);
  });
});

describe('execution preparation and heading disambiguation', () => {
  const span = (moduleId: string, line: number) => ({
    moduleId,
    start: { line, column: 0 },
    end: { line, column: 20 },
  });
  const sha256 = (content: string) =>
    createHash('sha256').update(content).digest('hex');

  test('disambiguates repeated child headings, deduplicates child figures/text blocks, and omits the execution footer', () => {
    const moduleId = 'synthetic.cso.py';
    const moduleHash = sha256('synthetic-module');
    const sourceManifest = [{ moduleId, sha256: moduleHash }];
    const sharedSvg = '<svg xmlns="http://www.w3.org/2000/svg"></svg>';
    const distinctSvg = '<svg xmlns="http://www.w3.org/2000/svg"><g/></svg>';
    const sharedSha = sha256(sharedSvg);
    const distinctSha = sha256(distinctSvg);
    const assetA = {
      id: 'asset-a',
      moduleId,
      path: 'a.svg',
      mediaType: 'image/svg+xml' as const,
      sha256: sharedSha,
    };
    const assetB = {
      id: 'asset-b',
      moduleId,
      path: 'b.svg',
      mediaType: 'image/svg+xml' as const,
      sha256: sharedSha,
    };
    const assetC = {
      id: 'asset-c',
      moduleId,
      path: 'c.svg',
      mediaType: 'image/svg+xml' as const,
      sha256: distinctSha,
    };
    const resolvedAssets = [
      {
        asset: assetA,
        dataUrl: `data:image/svg+xml;base64,${Buffer.from(sharedSvg).toString('base64')}`,
      },
      {
        asset: assetB,
        dataUrl: `data:image/svg+xml;base64,${Buffer.from(sharedSvg).toString('base64')}`,
      },
      {
        asset: assetC,
        dataUrl: `data:image/svg+xml;base64,${Buffer.from(distinctSvg).toString('base64')}`,
      },
    ];
    const rootSectionId = JSON.stringify(['section', 'root', 'main']);
    const webSectionId = JSON.stringify(['section', 'root/web_material', 'fn']);
    const webSubId = JSON.stringify(['section', 'root/web_material', 'sub']);
    const flangeSectionId = JSON.stringify([
      'section',
      'root/flange_material',
      'fn',
    ]);
    const uniqueSectionId = JSON.stringify(['section', 'root/helper', 'fn']);
    const enSymbolId = JSON.stringify(['symbol', 'root', 'en10025_part']);
    const depthSymbolId = JSON.stringify(['symbol', 'root', 'section_depth']);

    const execution: ExecutionPayload = {
      cso: {
        schemaVersion: '1.0.0',
        title: 'Synthetic execution',
        source: { id: 'synthetic', metadata: {} },
        rootSectionIds: [rootSectionId],
        sections: [
          {
            id: rootSectionId,
            title: 'Check',
            metadata: {
              invocationId: 'root',
              localId: 'main',
              location: span(moduleId, 1),
            },
            items: [
              {
                kind: 'symbol',
                symbol: {
                  id: enSymbolId,
                  glyph: 'p',
                  unit: '',
                  description: 'Standard part',
                  valueTree: {
                    rootKey: 'n1',
                    result: { kind: 'number', value: 2, numericKind: 'int' },
                    nodes: [
                      {
                        key: 'n1',
                        mode: 'LITERAL',
                        literal: {
                          kind: 'number',
                          value: 2,
                          numericKind: 'int',
                        },
                        result: {
                          kind: 'number',
                          value: 2,
                          numericKind: 'int',
                        },
                      },
                    ],
                  },
                  metadata: {
                    invocationId: 'root',
                    localId: 'en10025_part',
                    location: span(moduleId, 2),
                  },
                },
              },
              {
                kind: 'symbol',
                symbol: {
                  id: depthSymbolId,
                  glyph: 'h',
                  unit: 'mm',
                  description: 'Section depth',
                  valueTree: {
                    rootKey: 'n1',
                    result: { kind: 'number', value: 300 },
                    nodes: [
                      {
                        key: 'n1',
                        mode: 'LITERAL',
                        literal: { kind: 'number', value: 300 },
                        result: { kind: 'number', value: 300 },
                      },
                    ],
                  },
                  metadata: {
                    invocationId: 'root',
                    localId: 'section_depth',
                    location: span(moduleId, 3),
                  },
                },
              },
              {
                kind: 'section',
                id: webSectionId,
                metadata: {
                  invocationId: 'root',
                  location: span(moduleId, 4),
                },
              },
              {
                kind: 'section',
                id: flangeSectionId,
                metadata: {
                  invocationId: 'root',
                  location: span(moduleId, 5),
                },
              },
              {
                kind: 'section',
                id: uniqueSectionId,
                metadata: {
                  invocationId: 'root',
                  location: span(moduleId, 6),
                },
              },
            ],
          },
          {
            id: webSectionId,
            title: 'Nominal yield strength',
            metadata: {
              invocationId: 'root/web_material',
              localId: 'fn',
              location: span(moduleId, 10),
            },
            items: [
              {
                kind: 'figure',
                id: JSON.stringify(['figure', 'root/web_material', 'fig-1']),
                figure: {
                  assetId: 'asset-a',
                  caption: 'Diagram',
                  alt: 'Diagram',
                },
                metadata: {
                  invocationId: 'root/web_material',
                  localId: 'fig-1',
                  location: span(moduleId, 11),
                },
              },
              {
                kind: 'text',
                id: JSON.stringify([
                  'text',
                  'root/web_material',
                  'input-precondition-12',
                ]),
                text: { content: 'Requires  t > 0.' },
                metadata: {
                  invocationId: 'root/web_material',
                  localId: 'input-precondition-12',
                  location: span(moduleId, 12),
                },
              },
              {
                kind: 'text',
                id: JSON.stringify(['text', 'root/web_material', 'note-13']),
                text: { content: 'Authored note' },
                metadata: {
                  invocationId: 'root/web_material',
                  localId: 'note-13',
                  location: span(moduleId, 13),
                },
              },
              {
                kind: 'section',
                id: webSubId,
                metadata: {
                  invocationId: 'root/web_material',
                  location: span(moduleId, 14),
                },
              },
            ],
          },
          {
            id: webSubId,
            title: 'Nominal yield strength',
            metadata: {
              invocationId: 'root/web_material',
              localId: 'sub',
              location: span(moduleId, 15),
            },
            items: [],
          },
          {
            id: flangeSectionId,
            title: 'Nominal yield strength',
            metadata: {
              invocationId: 'root/flange_material',
              localId: 'fn',
              location: span(moduleId, 10),
            },
            items: [
              {
                kind: 'figure',
                id: JSON.stringify(['figure', 'root/flange_material', 'fig-1']),
                figure: {
                  assetId: 'asset-b',
                  caption: 'Diagram',
                  alt: 'Diagram',
                },
                metadata: {
                  invocationId: 'root/flange_material',
                  localId: 'fig-1',
                  location: span(moduleId, 11),
                },
              },
              {
                kind: 'text',
                id: JSON.stringify([
                  'text',
                  'root/flange_material',
                  'input-precondition-12',
                ]),
                text: { content: 'Requires t > 0.' },
                metadata: {
                  invocationId: 'root/flange_material',
                  localId: 'input-precondition-12',
                  location: span(moduleId, 12),
                },
              },
              {
                kind: 'text',
                id: JSON.stringify([
                  'text',
                  'root/flange_material',
                  'input-precondition-16',
                ]),
                text: { content: 'Requires grade valid.' },
                metadata: {
                  invocationId: 'root/flange_material',
                  localId: 'input-precondition-16',
                  location: span(moduleId, 16),
                },
              },
              {
                kind: 'text',
                id: JSON.stringify(['text', 'root/flange_material', 'note-13']),
                text: { content: 'Authored note' },
                metadata: {
                  invocationId: 'root/flange_material',
                  localId: 'note-13',
                  location: span(moduleId, 13),
                },
              },
              {
                kind: 'figure',
                id: JSON.stringify(['figure', 'root/flange_material', 'fig-2']),
                figure: { assetId: 'asset-c', caption: 'Other', alt: 'Other' },
                metadata: {
                  invocationId: 'root/flange_material',
                  localId: 'fig-2',
                  location: span(moduleId, 17),
                },
              },
            ],
          },
          {
            id: uniqueSectionId,
            title: 'Single helper',
            metadata: {
              invocationId: 'root/helper',
              localId: 'fn',
              location: span(moduleId, 20),
            },
            items: [],
          },
        ],
      },
      entry: {
        moduleId,
        function: 'check',
        sourceHash: moduleHash,
        invocationId: 'root',
        resolvedInputs: { en10025_part: 2, section_depth: 300 },
      },
      sourceManifest,
      sourceClosureHash: sourceClosureHash(sourceManifest),
      invocations: [
        {
          id: 'root',
          moduleId,
          function: 'check',
          resolvedInputs: { en10025_part: 2, section_depth: 300 },
          inputBindings: [
            {
              kind: 'parsedDefault',
              parameterName: 'en10025_part',
              parameterLocation: span(moduleId, 1),
              value: 2,
              defaultLocation: span(moduleId, 1),
            },
            {
              kind: 'parsedDefault',
              parameterName: 'section_depth',
              parameterLocation: span(moduleId, 1),
              value: 300,
              defaultLocation: span(moduleId, 1),
            },
          ],
          symbols: [
            {
              symbolId: enSymbolId,
              localId: 'en10025_part',
              variableName: 'en10025_part',
              definitionLocation: span(moduleId, 2),
              kind: 'input',
              givenSource: {
                kind: 'parameter',
                parameterName: 'en10025_part',
              },
            },
            {
              symbolId: depthSymbolId,
              localId: 'section_depth',
              variableName: 'section_depth',
              definitionLocation: span(moduleId, 3),
              kind: 'input',
              givenSource: {
                kind: 'parameter',
                parameterName: 'section_depth',
              },
            },
          ],
        },
        {
          id: 'root/web_material',
          parentInvocationId: 'root',
          callBindingName: 'web_material',
          callSite: span(moduleId, 4),
          moduleId,
          function: 'yield_strength',
          resolvedInputs: {},
          inputBindings: [],
          symbols: [],
        },
        {
          id: 'root/flange_material',
          parentInvocationId: 'root',
          callBindingName: 'flange_material',
          callSite: span(moduleId, 5),
          moduleId,
          function: 'yield_strength',
          resolvedInputs: {},
          inputBindings: [],
          symbols: [],
        },
        {
          id: 'root/helper',
          parentInvocationId: 'root',
          callBindingName: 'helper',
          callSite: span(moduleId, 6),
          moduleId,
          function: 'helper',
          resolvedInputs: {},
          inputBindings: [],
          symbols: [],
        },
      ],
      observations: [
        {
          symbolId: enSymbolId,
          invocationId: 'root',
          kind: 'input',
          value: 2,
          numericKind: 'int',
          definitionLocation: span(moduleId, 2),
        },
        {
          symbolId: depthSymbolId,
          invocationId: 'root',
          kind: 'input',
          value: 300,
          definitionLocation: span(moduleId, 3),
        },
      ],
      operationObservations: [],
      assets: [assetA, assetB, assetC],
      versions: {
        pythonPackage: '0.1.0-synthetic',
        pythonInterpreter: 'synthetic',
        pythonVersion: '3.14',
      },
    };

    const document = prepareExecutionDocument({
      execution,
      assets: resolvedAssets,
    });
    const byId = new Map(
      document.sections.map((section) => [section.id, section]),
    );
    expect(byId.get(webSectionId)?.title).toBe(
      'Nominal yield strength — web material (wm)',
    );
    expect(byId.get(flangeSectionId)?.title).toBe(
      'Nominal yield strength — flange material (fm)',
    );
    expect(byId.get(webSubId)?.title).toBe('Nominal yield strength');
    expect(byId.get(uniqueSectionId)?.title).toBe('Single helper');

    const flangeItems = byId.get(flangeSectionId)?.items ?? [];
    expect(flangeItems.map((item) => item.localId)).toEqual([
      'input-precondition-16',
      'fig-2',
    ]);
    expect(flangeItems.map((item) => item.sourcePlacementId)).toEqual([
      JSON.stringify([flangeSectionId, 2]),
      JSON.stringify([flangeSectionId, 4]),
    ]);
    expect(document.assets).toHaveLength(3);

    const html = render(document);
    expect(html).not.toMatch(/<footer\b/);
    expect(html).not.toContain('Source calculation:');
    expect(html).not.toContain('Supplied values:');
    expect(
      html.match(
        /<div class="cso-prose-body"[^>]*><p>Authored note<\/p><\/div>/g,
      ),
    ).toHaveLength(1);
    expect(
      html.match(/<span class="sr-only">Authored note<\/span>/g),
    ).toHaveLength(1);
    expect(
      html.match(
        /<div class="cso-prose-body"[^>]*><p>Requires\s+t &gt; 0\.<\/p><\/div>/g,
      ),
    ).toHaveLength(1);
    expect(
      html.match(/<span class="sr-only">Requires\s+t &gt; 0\.<\/span>/g),
    ).toHaveLength(1);
    expect(html).toContain('Requires grade valid.');
  });
});

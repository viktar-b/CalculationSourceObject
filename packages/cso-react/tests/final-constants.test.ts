import { PreparedDocumentSchema } from '@cs-object/core';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, test } from 'vitest';
import { PreparedFormulaSheet } from '../src/PreparedFormulaSheet.tsx';

const makeSymbol = (
  id: string,
  glyph: string,
  description: string,
  unit: string,
  value: number,
  formulaDeps?: readonly { id: string }[],
) => ({
  id,
  glyph,
  description,
  unit,
  valueTree: formulaDeps
    ? {
        rootKey: 'r',
        result: { kind: 'number' as const, value },
        nodes: [
          ...formulaDeps.map((dep, idx) => ({
            key: `d${idx}`,
            mode: 'SYMBOL' as const,
            symbol: { id: dep.id },
          })),
          {
            key: 'r',
            mode: 'FUNCTION' as const,
            funcSpec: { id: 'fg.multiply' },
            funcArgs: formulaDeps.map((_, idx) => ({ key: `d${idx}` })),
            result: { kind: 'number' as const, value },
          },
        ],
      }
    : {
        rootKey: 'n1',
        result: { kind: 'number' as const, value },
        nodes: [
          {
            key: 'n1',
            mode: 'LITERAL' as const,
            literal: { kind: 'number' as const, value },
          },
        ],
      },
});

describe('Option B constant rendering in PreparedFormulaSheet', () => {
  test('renders leading constants in dedicated Constants sub-band and mid-body constants inline with Const badge', () => {
    const doc = PreparedDocumentSchema.parse({
      documentVersion: '2',
      title: 'Steel bar check',
      source: {
        kind: 'legacy',
        fixtureId: 'const-render',
        fixtureSha256: 'a'.repeat(64),
      },
      context: [],
      rootSectionIds: ['root'],
      constantSymbolIds: ['sym-e', 'sym-gamma'],
      outputSymbolIds: ['sym-out'],
      sections: [
        {
          id: 'root',
          title: 'Axial stiffness',
          sourcePlacementId: 'sec-root',
          context: [],
          items: [
            {
              kind: 'symbol',
              sourcePlacementId: 'p-area',
              context: [],
              operands: [],
              symbol: makeSymbol('sym-area', 'A_{bar}', 'Cross-sectional area', 'mm^2', 1000),
            },
            {
              kind: 'symbol',
              sourcePlacementId: 'p-e',
              context: [],
              operands: [],
              symbol: makeSymbol('sym-e', 'E_{st}', 'Elastic modulus of steel', 'N/mm^2', 210000),
            },
            {
              kind: 'symbol',
              sourcePlacementId: 'p-ea',
              context: [],
              operands: [],
              symbol: makeSymbol('sym-ea', 'EA_{bar}', 'Axial rigidity', 'N', 210000000, [
                { id: 'sym-e' },
                { id: 'sym-area' },
              ]),
            },
            {
              kind: 'symbol',
              sourcePlacementId: 'p-gamma',
              context: [],
              operands: [],
              symbol: makeSymbol('sym-gamma', 'γ_{M0}', 'Partial safety factor', '', 1.0),
            },
            {
              kind: 'symbol',
              sourcePlacementId: 'p-out',
              context: [],
              operands: [],
              symbol: makeSymbol('sym-out', 'EA_{d}', 'Design rigidity', 'N', 210000000, [
                { id: 'sym-ea' },
                { id: 'sym-gamma' },
              ]),
            },
          ],
        },
      ],
      detachedSymbols: [],
      assets: [],
      historicalReviews: [],
    });

    const html = renderToStaticMarkup(
      createElement(PreparedFormulaSheet, { document: doc }),
    );

    // Single-root report suppresses redundant root heading and promotes
    // Key results -> Inputs -> Constants -> Calculations to numbered h2 sections.
    expect(html).not.toContain('>Axial stiffness<');
    expect(html).toContain(
      '<h2 class="cso-summary-head" data-section-depth="0" data-section-number="1"><span class="cso-section-number">1</span> <span class="cso-section-title">Key results</span></h2>',
    );
    expect(html).toContain(
      '<h2 data-section-depth="0" data-section-number="2" class="cso-section-heading"><span class="cso-section-number">2</span> <span class="cso-section-title">Inputs</span></h2>',
    );
    expect(html).toContain(
      '<h2 data-section-depth="0" data-section-number="3" data-constants-band="true" class="cso-section-heading"><span class="cso-section-number">3</span> <span class="cso-section-title">Constants</span><span class="cso-section-note">Fixed basis (non-input)</span></h2>',
    );
    expect(html).toContain(
      '<h2 data-section-depth="0" data-section-number="4" class="cso-section-heading"><span class="cso-section-number">4</span> <span class="cso-section-title">Calculations</span></h2>',
    );
    expect(html).toContain('cso-quantity-group--constants');

    // Constant rows carry the constant role class.
    const constantRowMatches = html.match(/cso-symbol-row--constant/g) ?? [];
    expect(constantRowMatches.length).toBe(2);

    // Only the mid-body inline constant gets the quiet Const badge (not the leading band row).
    const badgeMatches = html.match(/class="cso-constant-badge"/g) ?? [];
    expect(badgeMatches.length).toBe(1);
    expect(html).toContain('>Const<');

    // Input row stays distinct from constant rows and appears before the Constants band.
    const areaIdx = html.indexOf('data-source-placement="p-area"');
    const bandIdx = html.indexOf('cso-quantity-group--constants');
    const constIdx = html.indexOf('data-source-placement="p-e"');
    expect(areaIdx).toBeGreaterThan(-1);
    expect(bandIdx).toBeGreaterThan(areaIdx);
    expect(constIdx).toBeGreaterThan(bandIdx);
    expect(html).toContain('cso-symbol-row--output');
  });

  test('keeps mid-body constant inside the same quantity group as preceding formulas (no double-line split)', () => {
    const doc = PreparedDocumentSchema.parse({
      documentVersion: '2',
      title: 'Formula then inline constant',
      source: {
        kind: 'legacy',
        fixtureId: 'mid-body-group',
        fixtureSha256: 'b'.repeat(64),
      },
      context: [],
      rootSectionIds: ['root'],
      constantSymbolIds: ['sym-esc'],
      sections: [
        {
          id: 'root',
          title: 'Curves and offset',
          sourcePlacementId: 'sec-root',
          context: [],
          items: [
            {
              kind: 'symbol',
              sourcePlacementId: 'p-f1',
              context: [],
              operands: [],
              symbol: makeSymbol('sym-f1', 'α_{z}', 'Imperfection factor', '', 0.49, [
                { id: 'sym-esc' },
              ]),
            },
            {
              kind: 'symbol',
              sourcePlacementId: 'p-esc',
              context: [],
              operands: [],
              symbol: makeSymbol(
                'sym-esc',
                'e_{sc}',
                'Shear-centre offset',
                'mm',
                0,
              ),
            },
          ],
        },
      ],
      detachedSymbols: [],
      assets: [],
      historicalReviews: [],
    });

    const html = renderToStaticMarkup(
      createElement(PreparedFormulaSheet, { document: doc }),
    );
    const groupCount = (html.match(/class="cso-quantity-group/g) ?? []).length;
    expect(groupCount).toBe(1);
    expect(html).not.toContain('data-constants-band="true"');
    expect(html).toContain('class="cso-constant-badge"');
  });

  test('numbers pure-constants subsections directly and promotes mixed subsection constants to numbered children', () => {
    const doc = PreparedDocumentSchema.parse({
      documentVersion: '2',
      title: 'Composed member check',
      source: {
        kind: 'legacy',
        fixtureId: 'nested-constants',
        fixtureSha256: 'c'.repeat(64),
      },
      context: [],
      rootSectionIds: ['root'],
      constantSymbolIds: ['sym-gamma', 'sym-nu'],
      outputSymbolIds: ['sym-g'],
      sections: [
        {
          id: 'root',
          title: 'Composed root',
          sourcePlacementId: 'sec-root',
          context: [],
          items: [
            {
              kind: 'section',
              id: 'na',
              sourcePlacementId: 'ref-na',
              context: [],
            },
            {
              kind: 'section',
              id: 'torsion',
              sourcePlacementId: 'ref-torsion',
              context: [],
            },
          ],
        },
        {
          id: 'na',
          title: 'National Annex parameters',
          sourcePlacementId: 'sec-na',
          context: [],
          items: [
            {
              kind: 'symbol',
              sourcePlacementId: 'p-gamma',
              context: [],
              operands: [],
              symbol: makeSymbol('sym-gamma', 'γ_{M0}', 'Partial factor', '', 1.0),
            },
          ],
        },
        {
          id: 'torsion',
          title: 'Torsional buckling',
          sourcePlacementId: 'sec-torsion',
          context: [],
          items: [
            {
              kind: 'symbol',
              sourcePlacementId: 'p-nu',
              context: [],
              operands: [],
              symbol: makeSymbol('sym-nu', 'ν_{st}', 'Poisson ratio', '', 0.3),
            },
            {
              kind: 'section',
              id: 'pure-torsion',
              sourcePlacementId: 'ref-pure-torsion',
              context: [],
            },
          ],
        },
        {
          id: 'pure-torsion',
          title: 'Pure torsional mode',
          sourcePlacementId: 'sec-pure-torsion',
          context: [],
          items: [
            {
              kind: 'symbol',
              sourcePlacementId: 'p-g',
              context: [],
              operands: [],
              symbol: makeSymbol('sym-g', 'G_{st}', 'Shear modulus', 'N/mm^2', 80769.2, [
                { id: 'sym-nu' },
              ]),
            },
          ],
        },
      ],
      detachedSymbols: [],
      assets: [],
      historicalReviews: [],
    });

    const html = renderToStaticMarkup(
      createElement(PreparedFormulaSheet, { document: doc }),
    );
    expect(html).not.toContain('>Composed root<');
    // 1 Key results -> 2 National Annex parameters (pure constants) -> 3 Torsional buckling -> 3.1 Constants -> 3.2 Pure torsional mode
    expect(html).toContain('data-section-number="1"');
    expect(html).toContain(
      '<h2 data-source-placement="sec-na" data-section-depth="0" data-section-number="2" data-constants-band="true" class="cso-section-heading"><span class="cso-section-number">2</span> <span class="cso-section-title">National Annex parameters</span><span class="cso-section-note">Fixed basis (non-input)</span></h2>',
    );
    expect(html).not.toContain('data-section-number="2.1"');
    expect(html).toContain(
      '<h2 data-source-placement="sec-torsion" data-section-depth="0" data-section-number="3" class="cso-section-heading"><span class="cso-section-number">3</span> <span class="cso-section-title">Torsional buckling</span></h2>',
    );
    expect(html).toContain(
      '<h3 data-section-depth="1" data-section-number="3.1" data-constants-band="true" class="cso-section-heading"><span class="cso-section-number">3.1</span> <span class="cso-section-title">Constants</span><span class="cso-section-note">Fixed basis (non-input)</span></h3>',
    );
    expect(html).toContain(
      '<h3 data-source-placement="sec-pure-torsion" data-section-depth="1" data-section-number="3.2" class="cso-section-heading"><span class="cso-section-number">3.2</span> <span class="cso-section-title">Pure torsional mode</span></h3>',
    );
  });
});

import { PreparedDocumentSchema } from '@cs-object/core';
import { expect, test } from 'vitest';
import { buildPreparedHtml } from '../src/prepared-html.ts';

const makeDocument = (title: string) =>
  PreparedDocumentSchema.parse({
    documentVersion: '2',
    title,
    source: { kind: 'legacy', fixtureId: 'f', fixtureSha256: 'a'.repeat(64) },
    context: [],
    rootSectionIds: ['root'],
    sections: [
      {
        id: 'root',
        title: 'Root',
        sourcePlacementId: 'sec-root',
        context: [],
        items: [],
      },
    ],
    detachedSymbols: [],
    assets: [],
    historicalReviews: [],
  });

test('buildPreparedHtml emits running print title on pages 2+ and omits it when blank', () => {
  const html = buildPreparedHtml(makeDocument('  Beam Check  '));
  expect(html).toContain(
    '@media print{@page{margin:14mm 10mm 12mm 10mm;@top-left{content:"Beam Check";font-family:var(--cso-font-sans);font-size:8.5px;color:#667085;vertical-align:bottom;padding-bottom:2mm;max-width:140mm;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}}@page :first{margin-top:10mm;@top-left{content:none;}}}',
  );

  const blank = buildPreparedHtml(makeDocument('   '));
  expect(blank).not.toContain('@top-left');
});

test('buildPreparedHtml escapes </style>, quotes, slashes, newlines and control chars in print title', () => {
  const html = buildPreparedHtml(
    makeDocument('A "B" \\ </style>\nC\rD\fE\tF\u0007\u007f'),
  );
  expect(html.match(/<\/style>/g)).toHaveLength(1);
  expect(html).toContain(
    '@top-left{content:"A \\"B\\" \\\\ \\3c \\2f style\\3e  C D E\\9 F\\7 \\7f ";',
  );
});

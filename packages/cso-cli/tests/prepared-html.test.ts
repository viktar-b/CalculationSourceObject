import { readFileSync } from 'node:fs';
import { PreparedDocumentSchema, SheetDocumentSchema } from '@cs-object/core';
import { expect, test } from 'vitest';
import { renderFormulaSheetHtml } from '../src/development.ts';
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

test('standalone HTML wrappers avoid permanent formula-sheet-printing and print-root attributes', () => {
  const prepared = buildPreparedHtml(makeDocument('Standalone Check'));
  expect(prepared).toContain(
    '<body class="cso-standalone-report"><div class="cso-standalone-page">',
  );
  expect(prepared).not.toContain('class="formula-sheet-printing');
  expect(prepared).not.toContain('data-formula-sheet-print-root="true"');

  const sheet = SheetDocumentSchema.parse({
    id: 'dev-sheet',
    title: 'Dev Sheet',
    rootSectionId: 'root',
    sections: [{ id: 'root', title: 'Root', items: [] }],
    symbols: [],
  });
  const devHtml = renderFormulaSheetHtml(sheet, {
    css: 'body{}',
    title: 'Dev Sheet',
  });
  expect(devHtml).toContain(
    '<body class="cso-standalone-report"><div class="cso-standalone-page">',
  );
  expect(devHtml).not.toContain('formula-sheet-printing');
  expect(devHtml).not.toContain('data-formula-sheet-print-root');
});

test('pdf-rendering loads bundled print helper without Function.prototype.toString injection or bypassCSP', () => {
  const source = readFileSync(
    new URL('../src/pdf-rendering.ts', import.meta.url),
    'utf8',
  );
  expect(source).not.toContain('.toString()');
  expect(source).not.toContain('bypassCSP');
  expect(source).toContain('addScriptTag');
});

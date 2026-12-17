import { describe, expect, test } from 'vitest';
import { PreparedDocumentSchema } from '../src/contracts/document.ts';

const hash = 'a'.repeat(64);
const functionIdentity = {
  moduleId: 'calc.cso.py',
  function: 'calc',
  sourceHash: hash,
  revision: hash,
};
const quantity = {
  selectionName: 'y',
  role: 'output' as const,
  glyph: 'y',
  description: 'Y',
  unit: '',
  formulaText: '2',
  symbolId: 'y',
};
const tableItem = (id: string, sourcePlacementId: string) => ({
  kind: 'table' as const,
  id,
  title: 'Cases',
  methodId: 'm1',
  functionIdentity,
  casesAxis: 'columns' as const,
  cases: [],
  groups: [],
  emptyState: 'No cases evaluated' as const,
  replacedSections: [],
  context: [],
  sourcePlacementId,
});
const makeDocument = (tables: ReturnType<typeof tableItem>[]) => ({
  documentVersion: '6' as const,
  title: 'Prepared tables',
  source: {
    kind: 'legacy' as const,
    fixtureId: 'prepared-tables',
    fixtureSha256: hash,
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
          kind: 'method' as const,
          id: 'm1',
          title: 'Method',
          functionIdentity,
          quantities: [quantity],
          content: [{ kind: 'quantity' as const, ...quantity }],
          helpers: [],
          symbols: [
            {
              id: 'y',
              glyph: 'y',
              unit: '',
              valueTree: {
                rootKey: 'n1',
                nodes: [
                  {
                    key: 'n1',
                    mode: 'LITERAL' as const,
                    literal: { kind: 'number' as const, value: 2 },
                  },
                ],
              },
            },
          ],
          context: [],
          sourcePlacementId: 'p-method',
        },
        ...tables,
      ],
    },
  ],
  detachedSymbols: [],
  assets: [],
  historicalReviews: [],
});

describe('prepared document table placements', () => {
  test('accepts distinct table placement IDs and rejects duplicate table IDs', () => {
    expect(
      PreparedDocumentSchema.safeParse(
        makeDocument([tableItem('t1', 'p-t1'), tableItem('t2', 'p-t2')]),
      ).success,
    ).toBe(true);

    const duplicate = PreparedDocumentSchema.safeParse(
      makeDocument([tableItem('t1', 'p-t1'), tableItem('t1', 'p-t2')]),
    );
    expect(duplicate.success).toBe(false);
    if (!duplicate.success) {
      expect(duplicate.error.issues).toContainEqual(
        expect.objectContaining({
          code: 'custom',
          path: ['sections', 0, 'items', 2, 'id'],
          params: { diagnosticCode: 'DUPLICATE_DOCUMENT_CONTENT' },
        }),
      );
    }
  });
});

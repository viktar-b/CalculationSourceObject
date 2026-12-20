import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { type PreparedDocument, PreparedDocumentSchema } from '@cs-object/core';
import { PreparedFormulaSheet } from '@cs-object/react';
import type {
  applyPageSearchHighlights,
  clearPageSearchHighlights,
  setActivePageSearchMatch,
} from '@cs-object/react/workspace';
import { type Browser, chromium, type Page } from 'playwright';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';

const require = createRequire(import.meta.url);
const esbuild = require('esbuild') as typeof import('esbuild');

interface PageSearchApi {
  readonly applyPageSearchHighlights: typeof applyPageSearchHighlights;
  readonly clearPageSearchHighlights: typeof clearPageSearchHighlights;
  readonly setActivePageSearchMatch: typeof setActivePageSearchMatch;
}

declare global {
  interface Window {
    csoPageSearch: PageSearchApi;
  }
}

const pageSearchBundle = (): string => {
  const source = fileURLToPath(
    new URL(
      '../../../packages/cso-react/src/workspace/page-search.ts',
      import.meta.url,
    ),
  );
  const bundled = esbuild.buildSync({
    entryPoints: [source],
    bundle: true,
    write: false,
    format: 'iife',
    globalName: 'csoPageSearch',
    platform: 'browser',
  });
  const text = bundled.outputFiles[0]?.text;
  if (!text) throw new Error('Missing page-search browser bundle');
  return text;
};

const sampleDocument: PreparedDocument = PreparedDocumentSchema.parse({
  documentVersion: '2',
  title: 'Page Search Fixture',
  source: {
    kind: 'legacy',
    fixtureId: 'page-search-fixture',
    fixtureSha256: 'a'.repeat(64),
  },
  sourceMetadata: {},
  context: [],
  rootSectionIds: ['root'],
  detachedSymbols: [],
  assets: [],
  historicalReviews: [],
  sections: [
    {
      id: 'root',
      title: 'Plate Check',
      sourcePlacementId: '["root","heading"]',
      context: [],
      items: [
        {
          kind: 'symbol',
          sourcePlacementId: '["root",0]',
          context: [],
          operands: [],
          symbol: {
            id: 'lambda_p',
            glyph: 'bar(lambda)_p',
            unit: '',
            description: 'Plate slenderness',
            valueTree: {
              rootKey: 'v',
              result: { kind: 'number', value: 0.72 },
              nodes: [
                {
                  key: 'v',
                  mode: 'LITERAL',
                  literal: { kind: 'number', value: 0.72 },
                },
              ],
            },
          },
        },
        {
          kind: 'text',
          id: 'input-precondition-1',
          sourcePlacementId: '["root",1]',
          context: [],
          text: {
            content:
              'Input requirement: Web must clear fillets. Condition: b_p >= 2 * t_w and λ\u0304_rel < 1.0',
          },
        },
        {
          kind: 'text',
          id: 'note-1',
          sourcePlacementId: '["root",2]',
          context: [],
          text: {
            content:
              'Buckling limit requires c_p <= 42 and f_y = 355 MPa.\n- Verify flange compactness.',
          },
        },
      ],
    },
  ],
});

let browser: Browser;
let bundleText: string;
let sheetCss: string;

beforeAll(async () => {
  bundleText = pageSearchBundle();
  sheetCss = readFileSync(
    new URL(import.meta.resolve('@cs-object/react/style.css')),
    'utf8',
  );
  browser = await chromium.launch();
});

afterAll(async () => {
  await browser.close();
});

async function openPage(html: string): Promise<Page> {
  const page = await browser.newPage({
    viewport: { width: 1280, height: 1000 },
  });
  await page.setContent(
    `<!doctype html><html lang="en"><head><style>${sheetCss}</style></head><body>${html}</body></html>`,
  );
  await page.addScriptTag({ content: bundleText });
  return page;
}

describe('page search DOM highlighting', () => {
  test('skips .sr-only raw-text duplicates in FormattedProse and input constraints', async () => {
    const markup = renderToStaticMarkup(
      createElement(PreparedFormulaSheet, { document: sampleDocument }),
    );
    const page = await openPage(markup);
    try {
      // Confirm the rendered document actually contains .sr-only raw-text spans
      // alongside visible aria-hidden formatted prose and constraint views.
      const srOnlyCount = await page.evaluate(
        () => document.querySelectorAll('.sr-only').length,
      );
      expect(srOnlyCount).toBeGreaterThanOrEqual(2);

      const search = (query: string) =>
        page.evaluate((q) => {
          const hits = window.csoPageSearch.applyPageSearchHighlights(
            document,
            q,
          );
          return {
            count: hits.length,
            srOnlyHits: hits.filter((el) => el.closest('.sr-only') !== null)
              .length,
            srOnlyMarks: document.querySelectorAll(
              '.sr-only mark[data-cso-search-hit], .sr-only [data-cso-math-hit]',
            ).length,
            hits: hits.map((el) => {
              const rect = el.getBoundingClientRect();
              return {
                tag: (el.localName || el.tagName).toLowerCase(),
                text: (el.textContent ?? '').trim(),
                isMathHit: el.hasAttribute('data-cso-math-hit'),
                isMarkHit: el.hasAttribute('data-cso-search-hit'),
                inProseBody: el.closest('.cso-prose-body') !== null,
                inConstraintMath:
                  el.closest('.cso-input-constraint-math') !== null,
                inConstraintMsg:
                  el.closest('.cso-input-constraint-msg') !== null,
                visible: rect.width > 1 && rect.height > 1,
              };
            }),
          };
        }, query);

      // FormattedProse paragraph text matches once visibly in .cso-prose-body.
      const proseHit = await search('Buckling limit');
      expect(proseHit.count).toBe(1);
      expect(proseHit.srOnlyHits).toBe(0);
      expect(proseHit.srOnlyMarks).toBe(0);
      expect(proseHit.hits[0]).toMatchObject({
        tag: 'mark',
        text: 'Buckling limit',
        isMarkHit: true,
        inProseBody: true,
        visible: true,
      });

      // FormattedProse bullet item matches once visibly.
      const bulletHit = await search('Verify flange compactness');
      expect(bulletHit.count).toBe(1);
      expect(bulletHit.srOnlyHits).toBe(0);
      expect(bulletHit.hits[0]).toMatchObject({
        tag: 'mark',
        inProseBody: true,
        visible: true,
      });

      // ASCII comparison operator matches formatted Unicode "≤" once visibly, not raw "<=" in .sr-only.
      const comparisonHit = await search('<=');
      expect(comparisonHit.count).toBe(1);
      expect(comparisonHit.srOnlyHits).toBe(0);
      expect(comparisonHit.hits[0]).toMatchObject({
        tag: 'mark',
        text: '≤',
        inProseBody: true,
        visible: true,
      });

      // Input constraint message matches once visibly in .cso-input-constraint-msg.
      const constraintMsgHit = await search('Web must clear fillets');
      expect(constraintMsgHit.count).toBe(1);
      expect(constraintMsgHit.srOnlyHits).toBe(0);
      expect(constraintMsgHit.hits[0]).toMatchObject({
        tag: 'mark',
        text: 'Web must clear fillets',
        inConstraintMsg: true,
        visible: true,
      });

      // Input constraint MathML variable matches once visibly in .cso-input-constraint-math,
      // without double-matching raw "b_p" in the .sr-only span.
      const constraintVarHit = await search('b_p');
      expect(constraintVarHit.count).toBe(1);
      expect(constraintVarHit.srOnlyHits).toBe(0);
      expect(constraintVarHit.hits[0]).toMatchObject({
        tag: 'msub',
        isMathHit: true,
        inConstraintMath: true,
        visible: true,
      });

      // Overbarred Greek constraint glyph matches once visibly as MathML.
      const constraintGreekHit = await search('bar(lambda)_rel');
      expect(constraintGreekHit.count).toBe(1);
      expect(constraintGreekHit.srOnlyHits).toBe(0);
      expect(constraintGreekHit.hits[0]).toMatchObject({
        tag: 'msub',
        isMathHit: true,
        inConstraintMath: true,
        visible: true,
      });
    } finally {
      await page.close();
    }
  });

  test('skips nested .sr-only text/math and script/style/svg containers, and clears highlights cleanly', async () => {
    const page = await openPage(`
      <div class="sr-only">
        <span>alpha nested</span>
        <math><mi>α</mi></math>
      </div>
      <math class="sr-only"><mi>α</mi></math>
      <script>const alpha = 1;</script>
      <style>.alpha { color: red; }</style>
      <svg><text>alpha</text></svg>
      <p id="visible-prose">Visible alpha mention</p>
      <p id="visible-math"><math><mi>α</mi></math></p>
    `);
    try {
      const result = await page.evaluate(() => {
        const hits = window.csoPageSearch.applyPageSearchHighlights(
          document,
          'alpha',
        );
        window.csoPageSearch.setActivePageSearchMatch(hits, 0, {
          scroll: false,
        });
        const firstActive = hits.map((el) =>
          el.getAttribute('data-cso-search-active'),
        );
        window.csoPageSearch.setActivePageSearchMatch(hits, -1, {
          scroll: false,
        });
        const wrappedActive = hits.map((el) =>
          el.getAttribute('data-cso-search-active'),
        );

        const hitSummary = hits.map((el) => ({
          tag: (el.localName || el.tagName).toLowerCase(),
          parentId: el.closest('p')?.id ?? null,
          inSrOnly: el.closest('.sr-only') !== null,
        }));

        window.csoPageSearch.clearPageSearchHighlights(document);
        const afterClear = {
          marks: document.querySelectorAll('mark[data-cso-search-hit]').length,
          mathHits: document.querySelectorAll('[data-cso-math-hit]').length,
          activeHits: document.querySelectorAll('[data-cso-search-active]')
            .length,
          proseText: document.getElementById('visible-prose')?.textContent,
          proseChildNodes:
            document.getElementById('visible-prose')?.childNodes.length,
        };

        const repeatHits = window.csoPageSearch.applyPageSearchHighlights(
          document,
          'alpha',
        );
        window.csoPageSearch.clearPageSearchHighlights(document);

        return {
          hitSummary,
          firstActive,
          wrappedActive,
          afterClear,
          repeatCount: repeatHits.length,
        };
      });

      expect(result.hitSummary).toEqual([
        { tag: 'mark', parentId: 'visible-prose', inSrOnly: false },
        { tag: 'mi', parentId: 'visible-math', inSrOnly: false },
      ]);
      expect(result.firstActive).toEqual(['true', null]);
      expect(result.wrappedActive).toEqual([null, 'true']);
      expect(result.afterClear).toEqual({
        marks: 0,
        mathHits: 0,
        activeHits: 0,
        proseText: 'Visible alpha mention',
        proseChildNodes: 1,
      });
      expect(result.repeatCount).toBe(2);
    } finally {
      await page.close();
    }
  });
});

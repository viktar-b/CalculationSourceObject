import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import {
  CalculationDefinitionSchema,
  type PreparedDocument,
  PreparedDocumentSchema,
  sourceClosureHash,
} from '@cs-object/core';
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

const pageSearchAppBundle = (): string => {
  const workspaceEntry = fileURLToPath(
    new URL(import.meta.resolve('@cs-object/react/workspace')),
  );
  const bundled = esbuild.buildSync({
    stdin: {
      contents: `
        import { createElement } from 'react';
        import { createRoot } from 'react-dom/client';
        import { CalculationApp } from ${JSON.stringify(workspaceEntry)};
        const root = document.getElementById('root');
        if (!root) throw new Error('Missing #root');
        createRoot(root).render(createElement(CalculationApp, { navigation: 'dropdown' }));
      `,
      resolveDir: fileURLToPath(new URL('../../..', import.meta.url)),
      loader: 'js',
    },
    bundle: true,
    write: false,
    format: 'iife',
    platform: 'browser',
    define: { 'process.env.NODE_ENV': '"production"' },
  });
  const text = bundled.outputFiles[0]?.text;
  if (!text) throw new Error('Missing CalculationApp browser bundle');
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

describe('CalculationApp page search layout stability', () => {
  test('keeps the search box, input left edge, nav buttons, and outline menu stationary across 0-to-4-digit match counts', async () => {
    const appBundle = pageSearchAppBundle();
    const workspaceCss = readFileSync(
      new URL(import.meta.resolve('@cs-object/react/workspace.css')),
      'utf8',
    );
    const entryHash = 'a'.repeat(64);
    const manifest = [{ moduleId: 'layout_fixture', sha256: entryHash }];
    const definition = CalculationDefinitionSchema.parse({
      version: '1',
      function: 'layout_fixture',
      fingerprint: 'b'.repeat(64),
      entryModuleId: 'layout_fixture',
      entrySourceHash: entryHash,
      sourceManifest: manifest,
      sourceClosureHash: sourceClosureHash(manifest),
      inputs: [
        {
          name: 'span',
          numericType: 'float',
          glyph: 'L',
          description: 'Span',
          unit: 'm',
          default: 6,
        },
      ],
      outputs: [
        {
          name: 'moment',
          numericType: 'float',
          glyph: 'M',
          description: 'Moment',
          unit: 'kNm',
        },
      ],
    });
    const runId = '00000000-0000-4000-8000-000000000001';
    const reportHtml = `<!doctype html>
<html lang="en">
  <body>
    <div class="cso-standalone-page">
      <section id="sec-1">
        <h2 class="cso-section-heading" data-section-number="1">
          <span class="cso-section-title">Inputs</span>
        </h2>
        <p>${'onehit '.repeat(7)}</p>
        <p>${'twohit '.repeat(42)}</p>
      </section>
      <section id="sec-2">
        <h2 class="cso-section-heading" data-section-number="2">
          <span class="cso-section-title">Checks</span>
        </h2>
        <p>${'threehit '.repeat(370)}</p>
        <p>${'fourhit '.repeat(1050)}</p>
      </section>
    </div>
  </body>
</html>`;

    const page = await browser.newPage({
      viewport: { width: 960, height: 900 },
    });
    try {
      await page.route('http://cso.test/**', async (route) => {
        const url = new URL(route.request().url());
        if (url.pathname === '/') {
          await route.fulfill({
            status: 200,
            contentType: 'text/html; charset=utf-8',
            body: `<!doctype html><html lang="en"><head><style>${workspaceCss}</style></head><body><div id="root"></div><script>${appBundle}</script></body></html>`,
          });
          return;
        }
        if (url.pathname === '/api/reports') {
          await route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify([
              { id: 'layout-fixture', title: 'Layout Fixture' },
            ]),
          });
          return;
        }
        if (url.pathname === '/api/reports/layout-fixture/definition') {
          await route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify(definition),
          });
          return;
        }
        if (
          url.pathname === '/api/reports/layout-fixture/runs' &&
          route.request().method() === 'POST'
        ) {
          await route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify({
              id: runId,
              outputs: { moment: 12 },
              checks: {
                sourceToDocumentConsistency: { status: 'passed' },
                rendering: { status: 'not_applicable' },
              },
              html: `/api/reports/layout-fixture/runs/${runId}/report.html`,
              pdf: `/api/reports/layout-fixture/runs/${runId}/report.pdf`,
              evidence: `/api/reports/layout-fixture/runs/${runId}/evidence.json`,
            }),
          });
          return;
        }
        if (
          url.pathname ===
          `/api/reports/layout-fixture/runs/${runId}/report.html`
        ) {
          await route.fulfill({
            status: 200,
            contentType: 'text/html; charset=utf-8',
            body: reportHtml,
          });
          return;
        }
        if (url.pathname === '/api/events') {
          await route.fulfill({ status: 204, body: '' });
          return;
        }
        await route.fulfill({ status: 404, body: 'Not found' });
      });

      await page.goto('http://cso.test/', { waitUntil: 'domcontentloaded' });
      await page.locator('#page-search:enabled').waitFor({ state: 'visible' });
      await page
        .locator('#sheet-outline-trigger')
        .waitFor({ state: 'visible' });

      const readGeometry = () =>
        page.evaluate(() => {
          const box = document.querySelector('[data-slot="page-search"]');
          const input = document.getElementById('page-search');
          const outline = document.getElementById('sheet-outline-trigger');
          const count = document.getElementById('page-search-count');
          const prev = document.querySelector(
            'button[aria-label="Previous match"]',
          );
          const next = document.querySelector(
            'button[aria-label="Next match"]',
          );
          if (!box || !input || !outline) {
            throw new Error('Missing expected search or outline elements');
          }
          const toRect = (el: Element | null) => {
            if (!el) return null;
            const r = el.getBoundingClientRect();
            return {
              left: r.left,
              right: r.right,
              top: r.top,
              width: r.width,
              height: r.height,
            };
          };
          return {
            box: toRect(box),
            input: toRect(input),
            outline: toRect(outline),
            count: toRect(count),
            countText: count?.textContent ?? null,
            prev: toRect(prev),
            next: toRect(next),
          };
        });

      const baseline = await readGeometry();
      expect(baseline.count).toBeNull();
      if (!baseline.box || !baseline.input || !baseline.outline) {
        throw new Error('Missing baseline geometry');
      }
      const baseBox = baseline.box;
      const baseInput = baseline.input;
      const baseOutline = baseline.outline;

      const waitForCountText = async (expected: string) => {
        await page.waitForFunction(
          (target) =>
            document.getElementById('page-search-count')?.textContent ===
            target,
          expected,
        );
      };

      const assertStationary = (
        current: Awaited<ReturnType<typeof readGeometry>>,
      ) => {
        if (!current.box || !current.input || !current.outline) {
          throw new Error('Missing current geometry');
        }
        expect(current.box.left).toBeCloseTo(baseBox.left, 1);
        expect(current.box.right).toBeCloseTo(baseBox.right, 1);
        expect(current.box.top).toBeCloseTo(baseBox.top, 1);
        expect(current.box.width).toBeCloseTo(baseBox.width, 1);
        expect(current.input.left).toBeCloseTo(baseInput.left, 1);
        expect(current.input.top).toBeCloseTo(baseInput.top, 1);
        expect(current.outline.left).toBeCloseTo(baseOutline.left, 1);
        expect(current.outline.right).toBeCloseTo(baseOutline.right, 1);
        expect(current.outline.top).toBeCloseTo(baseOutline.top, 1);
        if (current.count) {
          expect(current.input.right).toBeLessThanOrEqual(
            current.count.left + 0.5,
          );
          expect(current.count.right).toBeLessThanOrEqual(
            current.box.right + 0.5,
          );
        }
      };

      const searchInput = page.locator('#page-search');
      let firstActiveArrows: { prevLeft: number; nextLeft: number } | undefined;

      for (const [query, expectedCount] of [
        ['nomatch', '0/0'],
        ['onehit', '1/7'],
        ['twohit', '1/42'],
        ['threehit', '1/370'],
        ['fourhit', '1/1050'],
      ] as const) {
        await searchInput.fill(query);
        await waitForCountText(expectedCount);
        const geo = await readGeometry();
        assertStationary(geo);
        if (!geo.prev || !geo.next) {
          throw new Error('Missing search navigation buttons');
        }
        if (!firstActiveArrows) {
          firstActiveArrows = {
            prevLeft: geo.prev.left,
            nextLeft: geo.next.left,
          };
        } else {
          expect(geo.prev.left).toBeCloseTo(firstActiveArrows.prevLeft, 1);
          expect(geo.next.left).toBeCloseTo(firstActiveArrows.nextLeft, 1);
        }
      }

      if (!firstActiveArrows) {
        throw new Error('Missing active arrow coordinates');
      }

      // Step from 1/370 -> 10/370 -> 100/370 via Next match / Enter without shifting layout.
      await searchInput.fill('threehit');
      await waitForCountText('1/370');
      const nextButton = page.getByRole('button', { name: 'Next match' });
      for (let step = 0; step < 9; step += 1) {
        await nextButton.click();
      }
      await waitForCountText('10/370');
      const atTen = await readGeometry();
      assertStationary(atTen);
      expect(atTen.next?.left).toBeCloseTo(firstActiveArrows.nextLeft, 1);

      await searchInput.focus();
      for (let step = 0; step < 90; step += 1) {
        await page.keyboard.press('Enter');
      }
      await waitForCountText('100/370');
      const atHundred = await readGeometry();
      assertStationary(atHundred);
      expect(atHundred.next?.left).toBeCloseTo(firstActiveArrows.nextLeft, 1);

      // Clearing search returns to idle with zero horizontal shift.
      await page.getByRole('button', { name: 'Clear page search' }).click();
      await page.waitForFunction(
        () => document.getElementById('page-search-count') === null,
      );
      const afterClear = await readGeometry();
      assertStationary(afterClear);

      // Phone-width viewport (320px) stays free of horizontal overflow both idle and with 4-digit counts.
      await page.setViewportSize({ width: 320, height: 700 });
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= window.innerWidth,
        ),
      ).toBe(true);
      await searchInput.fill('fourhit');
      await waitForCountText('1/1050');
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= window.innerWidth,
        ),
      ).toBe(true);
    } finally {
      await page.close();
    }
  });
});

import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { type Browser, chromium } from 'playwright';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';

const require = createRequire(import.meta.url);
const esbuild = require('esbuild') as typeof import('esbuild');

function buildSidebarHarnessBundle(): string {
  const workspaceEntry = fileURLToPath(
    new URL(import.meta.resolve('@cs-object/react/workspace')),
  );
  const bundled = esbuild.buildSync({
    stdin: {
      contents: `
        import { createElement, useState } from 'react';
        import { createRoot } from 'react-dom/client';
        import { WorkspaceSidebar } from ${JSON.stringify(workspaceEntry)};

        const reports = [
          {
            id: 'steel-i-beam-uls',
            title: 'EN 1993: Hot-rolled I-section ULS beam check',
            group: 'Members',
            standards: ['EN 1993-1-1', 'EN 1993-1-5'],
            kind: 'report',
          },
          {
            id: 'steel-pfc-shear',
            title: 'EN 1993: Parallel flange channel shear & web transverse force resistance',
            group: 'Members',
            standards: ['EN 1993-1-1', 'EN 1993-1-5'],
            kind: 'report',
          },
          {
            id: 'steel-fillet-weld',
            title: 'EN 1993-1-8 fillet weld resistance',
            group: 'Connections',
            standards: ['EN 1993-1-8'],
            kind: 'shared',
          },
          {
            id: 'steel-plate-buckling',
            title: 'EN 1993-1-5 plate buckling reduction factor for slender webs and flanges',
            group: 'Clauses',
            standards: ['EN 1993-1-5'],
            kind: 'shared',
          },
          {
            id: 'geo-square',
            title: 'Square section properties',
            group: 'Solid Shapes',
            kind: 'shared',
          },
        ];

        function Harness() {
          const [selected, setSelected] = useState(reports[0]);
          const [activeSurfaceId, setActiveSurfaceId] = useState(undefined);
          const [region, setRegion] = useState('cen');

          const headerSlot = createElement(
            'div',
            { 'data-slot': 'test-region-picker', className: 'flex min-w-0 items-center gap-1.5' },
            createElement('span', { className: 'shrink-0 text-[10px] uppercase' }, 'Region'),
            createElement(
              'select',
              {
                id: 'harness-region',
                value: region,
                onChange: (e) => setRegion(e.target.value),
                className: 'min-w-0 flex-1 rounded border px-1.5 py-0.5 text-xs',
              },
              createElement('option', { value: 'cen' }, 'CEN · Recommended'),
              createElement('option', { value: 'uk' }, 'UK · BS EN 1993 NA'),
            ),
          );

          const sections = [
            {
              kind: 'reports',
              id: 'steel',
              label: 'Steel',
              shortLabel: 'Sheets',
              railCode: 'EC3',
              code: 'EN 1993',
              headerSlot,
              treeSections: [
                {
                  id: 'members',
                  label: 'Members',
                  defaultOpen: true,
                  groups: [
                    {
                      id: 'hot-rolled-i',
                      label: 'Hot-rolled I',
                      items: [
                        { report: reports[0], label: 'ULS beam check' },
                      ],
                    },
                    {
                      id: 'pfc',
                      label: 'Channel (PFC)',
                      items: [
                        {
                          report: reports[1],
                          label: 'Shear & web transverse force resistance',
                        },
                      ],
                    },
                  ],
                },
                {
                  id: 'connections',
                  label: 'Connections · 1-8',
                  defaultOpen: false,
                  items: [
                    { report: reports[2], label: 'Fillet weld resistance' },
                  ],
                },
                {
                  id: 'clauses',
                  label: 'Clauses & Data',
                  defaultOpen: false,
                  groups: [
                    {
                      id: 'ec3-1-5',
                      label: 'EN 1993-1-5 · Plates & Webs',
                      items: [
                        {
                          report: reports[3],
                          label: 'Plate buckling reduction factor for slender webs and flanges',
                        },
                      ],
                    },
                  ],
                },
              ],
              ownsReport: (r) => r.id.startsWith('steel-'),
            },
            {
              kind: 'surface',
              id: 'tables',
              parentId: 'steel',
              label: 'Series Tables',
              shortLabel: 'Tables',
              railCode: '⊞',
              code: 'EN 1993',
              count: 20,
              headerSlot,
              renderSidebar: () =>
                createElement(
                  'div',
                  { id: 'custom-surface-sidebar', className: 'min-w-0 p-2 text-xs' },
                  'Custom Surface Sidebar',
                ),
              renderMain: () => createElement('div', null, 'Custom Surface Main'),
            },
            {
              kind: 'reports',
              id: 'geometry',
              label: 'Geometry',
              shortLabel: 'Geom',
              railCode: '2D',
              code: 'Shared 2D',
              pinnedBottom: true,
              groups: [
                {
                  id: 'geo-solid',
                  label: 'Solid Shapes',
                  items: [{ report: reports[4], label: 'Square' }],
                },
              ],
              ownsReport: (r) => r.id.startsWith('geo-'),
            },
          ];

          return createElement(
            'div',
            { style: { display: 'flex', height: '720px', width: '100%' } },
            createElement(WorkspaceSidebar, {
              reports,
              selected,
              onSelect: (r) => {
                setActiveSurfaceId(undefined);
                setSelected(r);
              },
              sections,
              activeSurfaceId,
              onSelectSurface: setActiveSurfaceId,
            }),
            createElement('div', { id: 'selected-id' }, selected.id),
            createElement(
              'div',
              { id: 'active-surface-id' },
              activeSurfaceId ?? 'none',
            ),
            createElement('div', { id: 'active-region' }, region),
          );
        }

        const root = document.getElementById('root');
        if (!root) throw new Error('Missing #root');
        createRoot(root).render(createElement(Harness));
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
  if (!text) throw new Error('Missing sidebar harness browser bundle');
  return text;
}

describe('WorkspaceSidebar unified rail and zero-overflow browser interaction', () => {
  let browser: Browser;

  beforeAll(async () => {
    browser = await chromium.launch();
  });

  afterAll(async () => {
    await browser.close();
  });

  test('renders 296px desktop rail+panel with collapsible tree sections, grouped surface pill, cross-section search, and zero horizontal overflow', async () => {
    const css = readFileSync(
      new URL(import.meta.resolve('@cs-object/react/workspace.css')),
      'utf8',
    );
    const script = buildSidebarHarnessBundle();
    const page = await browser.newPage({
      viewport: { width: 1280, height: 800 },
    });

    try {
      await page.setContent(
        `<!doctype html><html><head><style>${css}</style></head><body><div id="root"></div><script>${script}</script></body></html>`,
      );

      const sidebar = page.locator('.cso-workspace-sidebar');
      await sidebar.waitFor({ state: 'visible' });

      // Desktop sidebar is 296px = 46px rail + 250px panel
      const sidebarBox = await sidebar.boundingBox();
      expect(sidebarBox?.width).toBeGreaterThanOrEqual(295);
      expect(sidebarBox?.width).toBeLessThanOrEqual(297);
      const railBox = await sidebar
        .locator('[data-slot="workspace-rail"]')
        .boundingBox();
      expect(railBox?.width).toBeGreaterThanOrEqual(45);
      expect(railBox?.width).toBeLessThanOrEqual(47);

      // No tablist, no dead "+" placeholder, no clipped -left-1 bar
      expect(await sidebar.getByRole('tablist').count()).toBe(0);
      expect(
        await sidebar.locator('[aria-hidden="true"]', { hasText: '+' }).count(),
      ).toBe(0);

      // Starts on Steel with Members open, Connections & Clauses collapsed
      const steelGroup = sidebar.locator(
        '[data-slot="rail-section-group"][data-section-id="steel"]',
      );
      await steelGroup.waitFor({ state: 'visible' });
      expect(
        await steelGroup
          .getByRole('button', { name: /Steel \(EN 1993\)/ })
          .getAttribute('aria-pressed'),
      ).toBe('true');
      expect(
        await sidebar
          .getByRole('link', { name: 'ULS beam check' })
          .getAttribute('aria-current'),
      ).toBe('page');
      expect(
        await sidebar.getByRole('link', { name: /Fillet weld/ }).count(),
      ).toBe(0);

      // Expand Connections · 1-8 and Clauses & Data -> EN 1993-1-5 · Plates & Webs
      await sidebar.getByRole('button', { name: /Connections · 1-8/ }).click();
      await sidebar
        .getByRole('link', { name: /Fillet weld resistance/ })
        .waitFor({ state: 'visible' });

      await sidebar.getByRole('button', { name: /Clauses & Data/ }).click();
      await sidebar
        .getByRole('button', { name: /EN 1993-1-5 · Plates & Webs/ })
        .click();
      await sidebar
        .getByRole('link', { name: /Plate buckling reduction factor/ })
        .waitFor({ state: 'visible' });

      // Zero horizontal overflow with longest wrapped items expanded
      const overflowReport = await page.evaluate(() => {
        const aside = document.querySelector<HTMLElement>(
          '.cso-workspace-sidebar',
        );
        const scroller = aside?.querySelector<HTMLElement>(
          '[data-slot="sidebar-scroller"]',
        );
        if (!aside || !scroller)
          return { missing: true, violations: [] as string[] };
        const asideRect = aside.getBoundingClientRect();
        const violations: string[] = [];
        if (aside.scrollWidth > aside.clientWidth + 1) {
          violations.push(`aside:${aside.scrollWidth}>${aside.clientWidth}`);
        }
        if (scroller.scrollWidth > scroller.clientWidth + 1) {
          violations.push(
            `scroller:${scroller.scrollWidth}>${scroller.clientWidth}`,
          );
        }
        for (const el of aside.querySelectorAll<HTMLElement>('a, button')) {
          const rect = el.getBoundingClientRect();
          if (rect.width === 0 || rect.height === 0) continue;
          if (el.scrollWidth > el.clientWidth + 1) {
            violations.push(
              `el-scroll:${el.textContent?.trim().slice(0, 24)}:${el.scrollWidth}>${el.clientWidth}`,
            );
          }
          if (rect.right > asideRect.right + 1) {
            violations.push(
              `el-right:${el.textContent?.trim().slice(0, 24)}:${rect.right}>${asideRect.right}`,
            );
          }
        }
        return { missing: false, violations };
      });
      expect(overflowReport).toEqual({ missing: false, violations: [] });

      // Switch to pinned-bottom Geometry section -> Region headerSlot is absent
      await sidebar
        .getByRole('button', { name: /Geometry \(Shared 2D\)/ })
        .click();
      expect(await sidebar.locator('#harness-region').count()).toBe(0);
      await sidebar.getByRole('link', { name: 'Square' }).waitFor({
        state: 'visible',
      });

      // Cross-section search from Geometry finds Steel fillet weld under "Other sections"
      const filterInput = sidebar.getByRole('searchbox', {
        name: 'Filter calculations',
      });
      await filterInput.fill('fillet');
      expect((await sidebar.textContent()) ?? '').toContain('Other sections');
      await sidebar
        .getByRole('link', { name: /Fillet weld resistance/ })
        .click();
      expect(await page.locator('#selected-id').textContent()).toBe(
        'steel-fillet-weld',
      );
      await filterInput.fill('');

      // Grouped surface pill activates Tables while preserving shared headerSlot
      const tablesButton = steelGroup.getByRole('button', {
        name: /Series Tables \(EN 1993\) \(20\)/,
      });
      await tablesButton.click();
      expect(await page.locator('#active-surface-id').textContent()).toBe(
        'tables',
      );
      expect(await tablesButton.getAttribute('aria-pressed')).toBe('true');
      await sidebar.locator('#harness-region').waitFor({ state: 'visible' });
      await sidebar
        .locator('#custom-surface-sidebar')
        .waitFor({ state: 'visible' });

      // Returning to Steel Sheets works in 1 click
      await steelGroup
        .getByRole('button', { name: /Steel \(EN 1993\)/ })
        .click();
      expect(await page.locator('#active-surface-id').textContent()).toBe(
        'none',
      );
      expect(await tablesButton.getAttribute('aria-pressed')).toBe('false');
    } finally {
      await page.close();
    }
  });

  test('navigates on a single click despite 6px trackpad micro-drag on sidebar links or an open SheetOutlineMenu', async () => {
    const css = readFileSync(
      new URL(import.meta.resolve('@cs-object/react/workspace.css')),
      'utf8',
    );
    const workspaceEntry = fileURLToPath(
      new URL(import.meta.resolve('@cs-object/react/workspace')),
    );
    const bundled = esbuild.buildSync({
      stdin: {
        contents: `
          import { createElement, useState } from 'react';
          import { createRoot } from 'react-dom/client';
          import { SheetOutlineMenu, WorkspaceSidebar } from ${JSON.stringify(workspaceEntry)};

          const reports = [
            { id: 'steel-summary', title: 'Summary', group: 'Hot-rolled I', kind: 'report' },
            { id: 'steel-properties', title: 'Section properties', group: 'Hot-rolled I', kind: 'report' },
            { id: 'steel-compression', title: 'Compression buckling', group: 'Hot-rolled I', kind: 'report' },
          ];

          const outlineEntries = [
            { id: 'sec-1', number: '1', title: 'Inputs', depth: 0, kind: 'section' },
            { id: 'sec-2', number: '2', title: 'Design checks', depth: 0, kind: 'section' },
          ];

          function Harness() {
            const [selected, setSelected] = useState(reports[0]);
            const sections = [
              {
                kind: 'reports',
                id: 'steel',
                label: 'Steel',
                shortLabel: 'Sheets',
                railCode: 'EC3',
                code: 'EN 1993',
                treeSections: [
                  {
                    id: 'members',
                    label: 'Members',
                    defaultOpen: true,
                    groups: [
                      {
                        id: 'hot-rolled-i',
                        label: 'Hot-rolled I',
                        items: reports.map((report) => ({
                          report,
                          label: report.title,
                          href: '/calc/' + report.id,
                        })),
                      },
                    ],
                  },
                ],
                ownsReport: () => true,
              },
            ];

            return createElement(
              'div',
              { style: { display: 'flex', height: '720px', width: '100%' } },
              createElement(WorkspaceSidebar, {
                reports,
                selected,
                onSelect: setSelected,
                sections,
              }),
              createElement(
                'div',
                { style: { padding: '16px', flex: 1 } },
                createElement(SheetOutlineMenu, {
                  entries: outlineEntries,
                  activeId: 'sec-1',
                  onSelect: () => {},
                }),
                createElement('div', { id: 'selected-id' }, selected.id),
              ),
            );
          }

          createRoot(document.getElementById('root')).render(createElement(Harness));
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
    const script = bundled.outputFiles[0]?.text;
    if (!script) throw new Error('Missing click harness bundle');

    // Serve over HTTP so Chromium enables real native <a href> drag behavior
    // (about:blank suppresses link dragstart and would mask missing draggable=false).
    const html = `<!doctype html><html><head><meta charset="utf-8"><style>${css}</style></head><body><div id="root"></div><script>${script}</script></body></html>`;
    const server = createServer((_req, res) => {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(html);
    });
    await new Promise<void>((resolve) =>
      server.listen(0, '127.0.0.1', () => resolve()),
    );
    const address = server.address();
    const port =
      typeof address === 'object' && address !== null ? address.port : 0;

    const page = await browser.newPage({
      viewport: { width: 1280, height: 800 },
    });
    try {
      await page.goto(`http://127.0.0.1:${port}/`, {
        waitUntil: 'domcontentloaded',
      });
      const sidebar = page.locator('.cso-workspace-sidebar');
      await sidebar.waitFor({ state: 'visible' });

      // 1. 6px pointer micro-drag on a sidebar <a href> must still navigate on the 1st click
      const propsLink = sidebar.getByRole('link', {
        name: 'Section properties',
      });
      expect(await propsLink.getAttribute('draggable')).toBe('false');
      const propsBox = await propsLink.boundingBox();
      if (!propsBox) throw new Error('Missing propsLink box');
      const startX = propsBox.x + propsBox.width / 2;
      const startY = propsBox.y + propsBox.height / 2;
      await page.mouse.move(startX, startY);
      await page.mouse.down();
      await page.mouse.move(startX + 6, startY + 2, { steps: 3 });
      await page.mouse.up();
      expect(await page.locator('#selected-id').textContent()).toBe(
        'steel-properties',
      );

      // 2. Open SheetOutlineMenu, then single-click another sidebar link -> must navigate on 1st click
      await page.locator('#sheet-outline-trigger').click();
      await page.locator('#sheet-outline-menu').waitFor({ state: 'visible' });
      await sidebar.getByRole('link', { name: 'Compression buckling' }).click();
      expect(await page.locator('#selected-id').textContent()).toBe(
        'steel-compression',
      );
    } finally {
      await page.close();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});

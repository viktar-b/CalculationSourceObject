import { readFileSync } from 'node:fs';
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
            group: 'EN 1993 · Member Design Checks',
            standards: ['BS EN 1993-1-1', 'BS EN 1993-1-5'],
            kind: 'report',
          },
          {
            id: 'steel-shs-comp',
            title: 'EN 1993: Square hollow section compression capacity',
            group: 'EN 1993 · Compression Capacity',
            standards: ['BS EN 1993-1-1'],
            kind: 'report',
          },
          {
            id: 'steel-fillet-weld',
            title: 'EN 1993-1-8 fillet weld resistance',
            group: 'Shared · EN 1993',
            standards: ['BS EN 1993-1-8'],
            kind: 'shared',
          },
          {
            id: 'rc-slab-punching',
            title: 'EN 1992-1-1: Flat slab punching shear',
            group: 'EN 1992 · Slabs',
            standards: ['BS EN 1992-1-1'],
            kind: 'report',
          },
          {
            id: 'geo-square',
            title: 'Square section properties',
            group: 'Shared · Geometry',
            kind: 'shared',
          },
        ];

        const catalog = {
          disciplines: [
            { id: 'steel', label: 'Steel', shortLabel: 'Steel', railCode: 'EC3', code: 'EN 1993' },
            { id: 'concrete', label: 'Concrete', shortLabel: 'Conc', railCode: 'EC2', code: 'EN 1992' },
            { id: 'geometry', label: 'Geometry', shortLabel: 'Geom', railCode: '2D', code: 'Shared 2D', pinnedBottom: true },
          ],
          classify(report) {
            if (report.id === 'steel-i-beam-uls') {
              return {
                report,
                disciplineId: 'steel',
                layer: 'primary',
                sectionKey: 'hot-rolled-i',
                sectionLabel: 'Hot-rolled I-section',
                topicKey: 'member-checks',
                topicLabel: 'Member Design Checks',
                shortLabel: 'ULS beam check',
                topicItemLabel: 'Hot-rolled I-section · Beam',
              };
            }
            if (report.id === 'steel-shs-comp') {
              return {
                report,
                disciplineId: 'steel',
                layer: 'primary',
                sectionKey: 'shs',
                sectionLabel: 'Square hollow (SHS)',
                topicKey: 'compression',
                topicLabel: 'Compression Capacity',
                shortLabel: 'Compression capacity',
                topicItemLabel: 'Square hollow (SHS)',
              };
            }
            if (report.id === 'steel-fillet-weld') {
              return {
                report,
                disciplineId: 'steel',
                layer: 'reference',
                sectionKey: 'ec3-1-8',
                sectionLabel: 'EN 1993-1-8 · Connections',
                shortLabel: 'Fillet weld resistance',
                badge: '1-8',
              };
            }
            if (report.id === 'rc-slab-punching') {
              return {
                report,
                disciplineId: 'concrete',
                layer: 'primary',
                sectionKey: 'rc-slab',
                sectionLabel: 'Flat & two-way slab',
                topicKey: 'slabs',
                topicLabel: 'Slabs',
                shortLabel: 'Punching shear',
                topicItemLabel: 'Flat slab · Punching',
              };
            }
            return {
              report,
              disciplineId: 'geometry',
              layer: 'primary',
              sectionKey: 'solid',
              sectionLabel: 'Solid Shapes',
              shortLabel: 'Square',
            };
          },
        };

        const surfaces = [
          {
            id: 'tables',
            label: 'Series Tables',
            shortLabel: 'Tables',
            railCode: '⊞',
            code: 'EN 1993',
            parentDisciplineId: 'steel',
            count: 19,
            renderSidebar: () =>
              createElement(
                'div',
                { id: 'custom-surface-sidebar' },
                'Custom Surface Sidebar',
              ),
            renderMain: () => createElement('div', null, 'Custom Surface Main'),
          },
        ];

        function Harness() {
          const [selected, setSelected] = useState(reports[0]);
          const [activeSurfaceId, setActiveSurfaceId] = useState(undefined);
          return createElement(
            'div',
            { style: { display: 'flex', height: '720px', width: '100%' } },
            createElement(WorkspaceSidebar, {
              reports,
              selected,
              onSelect: setSelected,
              catalog,
              surfaces,
              activeSurfaceId,
              onSelectSurface: setActiveSurfaceId,
            }),
            createElement('div', { id: 'selected-id' }, selected.id),
            createElement(
              'div',
              { id: 'active-surface-id' },
              activeSurfaceId ?? 'none',
            ),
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

describe('WorkspaceSidebar discipline rail browser interaction', () => {
  let browser: Browser;

  beforeAll(async () => {
    browser = await chromium.launch();
  });

  afterAll(async () => {
    await browser.close();
  });

  test('switches disciplines, pivots Sections/Topics/Clauses, and jumps disciplines via cross-discipline search', async () => {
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

      const sidebarBox = await sidebar.boundingBox();
      expect(sidebarBox?.width).toBeGreaterThanOrEqual(290);
      expect(sidebarBox?.width).toBeLessThanOrEqual(320);

      // Starts on Steel -> Sections with active ULS beam check
      expect(
        await sidebar
          .getByRole('button', { name: /Steel \(EN 1993\)/ })
          .getAttribute('aria-pressed'),
      ).toBe('true');
      expect(
        await sidebar
          .getByRole('link', { name: 'ULS beam check' })
          .getAttribute('aria-current'),
      ).toBe('page');

      // Switch to Clauses tab -> displays EN 1993-1-8 group with quiet "1-8" badge and no [SHARED] pill
      await sidebar.getByRole('tab', { name: 'Clauses' }).click();
      const weldLink = sidebar.getByRole('link', {
        name: /Fillet weld resistance/,
      });
      await weldLink.waitFor({ state: 'visible' });
      const clausesText = (await sidebar.textContent()) ?? '';
      expect(clausesText).toContain('1-8');
      expect(clausesText).not.toContain('SHARED');

      // Switch to pinned-bottom Geometry rail button -> single-layer discipline omits redundant tablist
      await sidebar
        .getByRole('button', { name: /Geometry \(Shared 2D\)/ })
        .click();
      expect(await sidebar.getByRole('tablist').count()).toBe(0);
      await sidebar.getByRole('link', { name: 'Square' }).waitFor({
        state: 'visible',
      });

      // Cross-discipline search from Geometry finds Concrete punching shear under "Other disciplines"
      const filterInput = sidebar.getByRole('searchbox', {
        name: 'Filter calculations',
      });
      await filterInput.fill('punching');
      const searchText = (await sidebar.textContent()) ?? '';
      expect(searchText).toContain('Other disciplines');
      await sidebar.getByRole('link', { name: /Punching shear/ }).click();

      // Selecting cross-discipline search hit updates selected calculation and switches rail to Concrete (EC2)
      expect(await page.locator('#selected-id').textContent()).toBe(
        'rc-slab-punching',
      );
      await filterInput.fill('');
      expect(
        await sidebar
          .getByRole('button', { name: /Concrete \(EN 1992\)/ })
          .getAttribute('aria-pressed'),
      ).toBe('true');

      // Custom rail surface is grouped under Steel (EC3) inside a rail capsule
      const steelGroup = sidebar.locator(
        '[data-slot="rail-discipline-group"][data-discipline-id="steel"]',
      );
      await steelGroup.waitFor({ state: 'visible' });
      const tablesButton = steelGroup.getByRole('button', {
        name: /Series Tables \(EN 1993\) \(19\)/,
      });
      await tablesButton.waitFor({ state: 'visible' });
      expect(await tablesButton.getAttribute('aria-pressed')).toBe('false');

      // Clicking the custom surface button activates its sidebar and updates aria-pressed
      await tablesButton.click();
      expect(await page.locator('#active-surface-id').textContent()).toBe(
        'tables',
      );
      expect(await tablesButton.getAttribute('aria-pressed')).toBe('true');
      expect(
        await steelGroup
          .getByRole('button', { name: /Steel \(EN 1993\)/ })
          .getAttribute('aria-pressed'),
      ).toBe('false');
      await sidebar
        .locator('#custom-surface-sidebar')
        .waitFor({ state: 'visible' });

      // Clicking a discipline button returns from the custom surface to that discipline in 1 click
      await steelGroup
        .getByRole('button', { name: /Steel \(EN 1993\)/ })
        .click();
      expect(await page.locator('#active-surface-id').textContent()).toBe(
        'none',
      );
      expect(
        await steelGroup
          .getByRole('button', { name: /Steel \(EN 1993\)/ })
          .getAttribute('aria-pressed'),
      ).toBe('true');
      expect(await tablesButton.getAttribute('aria-pressed')).toBe('false');
      await sidebar
        .getByRole('link', { name: /Fillet weld resistance/ })
        .waitFor({ state: 'visible' });
      await sidebar.getByRole('tab', { name: 'Sections' }).click();
      await sidebar
        .getByRole('link', { name: 'ULS beam check' })
        .waitFor({ state: 'visible' });
    } finally {
      await page.close();
    }
  });
});

import { readFileSync } from 'node:fs';
import * as rootEntry from '@cs-object/react';
import * as workspace from '@cs-object/react/workspace';
import {
  CalculationApp,
  type CalculationAppProps,
  CalculationWorkspace,
  DEFAULT_GROUP_ID,
  filterAndGroupReports,
  formatGroupLabel,
  hasMixedReportKinds,
  matchesReportQuery,
  organizeWorkspaceCatalog,
  ReportPreview,
  readInputOverridesFromUrl,
  readReportIdFromHash,
  reportHashHref,
  resolveNavigationMode,
  type WorkspaceCatalogConfig,
  type WorkspaceCatalogDiscipline,
  type WorkspaceCustomSurface,
  type WorkspaceReportItem,
  WorkspaceSidebar,
} from '@cs-object/react/workspace';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, test } from 'vitest';

const sampleCatalog: readonly WorkspaceReportItem[] = [
  {
    id: 'en1993-yield-strength',
    title: 'EN 10025-2/-3/-4 nominal yield strength',
    group: 'shared/en1993/material',
    standards: ['BS EN 10025-2', 'BS EN 10025-3', 'BS EN 1993-1-1'],
    tags: ['steel', 'material', 'S355'],
    description: 'Thickness-stepped nominal minimum yield strength R_eH.',
    kind: 'shared',
  },
  {
    id: 'en1993-internal-plate-reduction',
    title: 'EN 1993-1-5 internal compression element reduction',
    group: 'shared/en1993/plates',
    standards: ['BS EN 1993-1-5'],
    tags: ['plate', 'buckling', 'EC3'],
    description:
      'Effective width and reduction factor rho for internal plates.',
    kind: 'shared',
  },
  {
    id: 'en1993-hot-formed-i-summary',
    title: 'EN 1993: Hot-formed I-section summary',
    group: 'steel/hot_rolled',
    standards: ['BS EN 1993-1-1', 'BS EN 10025-2'],
    tags: ['section', 'i-beam', 'composed'],
    description: 'Gross properties combined with thickness-dependent yield.',
    kind: 'report',
  },
  {
    id: 'square-section-properties',
    title: 'Structural Shape - Square',
    group: 'shared/geometry/sections',
    description: 'Solid square structural shape properties.',
  },
];

describe('@cs-object/react/workspace exports', () => {
  test('exposes the full workspace framework API without leaking into root entry', () => {
    expect(typeof workspace.CalculationApp).toBe('function');
    expect(typeof workspace.CalculationWorkspace).toBe('function');
    expect(typeof workspace.WorkspaceReportMenu).toBe('function');
    expect(typeof workspace.WorkspaceSidebar).toBe('function');
    expect('WorkspaceCommandPalette' in workspace).toBe(false);
    expect(typeof workspace.WorkspaceInputs).toBe('function');
    expect(typeof workspace.WorkspaceEmpty).toBe('function');
    expect(typeof workspace.ReportPreview).toBe('function');
    expect(typeof workspace.resolveNavigationMode).toBe('function');
    expect(typeof workspace.filterAndGroupReports).toBe('function');
    expect(typeof workspace.organizeWorkspaceCatalog).toBe('function');

    expect('CalculationApp' in rootEntry).toBe(false);
    expect('CalculationWorkspace' in rootEntry).toBe(false);
    expect('WorkspaceSidebar' in rootEntry).toBe(false);
  });

  test('publishes uncompiled Tailwind v4 workspace-theme.css with @source and zero-specificity defaults', () => {
    const themeCss = readFileSync(
      new URL('../dist/workspace-theme.css', import.meta.url),
      'utf8',
    );
    expect(themeCss).toContain('@source "./workspace.js";');
    expect(themeCss).toContain('@custom-variant dark (&:is(.dark *));');
    expect(themeCss).toContain('@custom-variant data-open');
    expect(themeCss).toContain('@custom-variant data-closed');
    expect(themeCss).toContain('@custom-variant data-disabled');
    expect(themeCss).toContain('@custom-variant data-highlighted');
    expect(themeCss).toContain(':where(:root)');
    expect(themeCss).toContain(':where(.dark)');
    expect(themeCss).toContain('@theme inline');
    expect(themeCss).toContain('@layer components');
    expect(themeCss).toContain('.cso-workspace-paper');
    expect(themeCss).toContain('.cso-workspace-sidebar');
  });

  test('compiles workspace.css from the canonical workspace-theme.css source', () => {
    const compiledCss = readFileSync(
      new URL('../dist/workspace.css', import.meta.url),
      'utf8',
    );
    expect(compiledCss).toContain(':where(:root)');
    expect(compiledCss).toContain(':where(.dark)');
    expect(compiledCss).toContain('.cso-workspace-paper');
    expect(compiledCss).toContain('.cso-workspace-sidebar');
    expect(compiledCss).toContain('data-open');
    expect(compiledCss).toContain('data-highlighted');
    expect(compiledCss).toContain('@media print');
  });
});

describe('adaptive navigation mode selection', () => {
  const ungrouped = (count: number): WorkspaceReportItem[] =>
    Array.from({ length: count }, (_, index) => ({
      id: `report-${index + 1}`,
      title: `Report ${index + 1}`,
    }));

  test('selects dropdown for up to 5 ungrouped reports in auto mode', () => {
    expect(resolveNavigationMode([], 'auto')).toBe('dropdown');
    expect(resolveNavigationMode(ungrouped(1), 'auto')).toBe('dropdown');
    expect(resolveNavigationMode(ungrouped(5), 'auto')).toBe('dropdown');
  });

  test('selects sidebar when report count exceeds 5 or any report defines a group', () => {
    expect(resolveNavigationMode(ungrouped(6), 'auto')).toBe('sidebar');
    expect(
      resolveNavigationMode(
        [{ id: 'single-grouped', title: 'Single', group: 'steel/hot_rolled' }],
        'auto',
      ),
    ).toBe('sidebar');
    expect(resolveNavigationMode(sampleCatalog, 'auto')).toBe('sidebar');
  });

  test('honors explicit dropdown and sidebar overrides', () => {
    expect(resolveNavigationMode(sampleCatalog, 'dropdown')).toBe('dropdown');
    expect(resolveNavigationMode(ungrouped(6), 'dropdown')).toBe('dropdown');
    expect(resolveNavigationMode(ungrouped(1), 'sidebar')).toBe('sidebar');
  });
});

describe('grouping, multi-field search, and URL hash helpers', () => {
  test('formats path-like group slugs while preserving human-authored labels', () => {
    expect(formatGroupLabel('shared/en1993/plates')).toBe(
      'Shared / EN1993 / Plates',
    );
    expect(formatGroupLabel('steel/hot_rolled')).toBe('Steel / Hot Rolled');
    expect(formatGroupLabel('Eurocode 3 — Buckling')).toBe(
      'Eurocode 3 — Buckling',
    );
  });

  test('detects mixed report and shared kinds accurately', () => {
    expect(hasMixedReportKinds(sampleCatalog)).toBe(true);
    expect(
      hasMixedReportKinds([
        { id: 'a', title: 'A' },
        { id: 'b', title: 'B', kind: 'report' },
      ]),
    ).toBe(false);
    expect(hasMixedReportKinds([{ id: 's', title: 'S', kind: 'shared' }])).toBe(
      false,
    );
  });

  test('matches queries across title, id, group, standards, tags, and description', () => {
    const plate = sampleCatalog[1];
    expect(matchesReportQuery(plate, '')).toBe(true);
    expect(matchesReportQuery(plate, 'internal compression')).toBe(true);
    expect(matchesReportQuery(plate, 'en1993-internal-plate')).toBe(true);
    expect(matchesReportQuery(plate, 'shared/en1993/plates')).toBe(true);
    expect(matchesReportQuery(plate, 'BS EN 1993-1-5')).toBe(true);
    expect(matchesReportQuery(plate, 'EC3 buckling')).toBe(true);
    expect(matchesReportQuery(plate, 'Effective width rho')).toBe(true);
    expect(matchesReportQuery(plate, 'EC3 concrete')).toBe(false);
  });

  test('filters by query and kind and groups preserving catalog order', () => {
    const allGroups = filterAndGroupReports([
      ...sampleCatalog,
      { id: 'ungrouped-report', title: 'Ungrouped check' },
    ]);
    expect(allGroups.map((group) => group.value)).toEqual([
      'shared/en1993/material',
      'shared/en1993/plates',
      'steel/hot_rolled',
      'shared/geometry/sections',
      DEFAULT_GROUP_ID,
    ]);

    const sharedOnly = filterAndGroupReports(sampleCatalog, { kind: 'shared' });
    expect(sharedOnly.flatMap((group) => group.items.map((r) => r.id))).toEqual(
      ['en1993-yield-strength', 'en1993-internal-plate-reduction'],
    );

    const reportsOnly = filterAndGroupReports(sampleCatalog, {
      kind: 'report',
    });
    expect(
      reportsOnly.flatMap((group) => group.items.map((r) => r.id)),
    ).toEqual(['en1993-hot-formed-i-summary', 'square-section-properties']);

    const standardSearch = filterAndGroupReports(sampleCatalog, {
      query: '10025-2',
    });
    expect(
      standardSearch.flatMap((group) => group.items.map((r) => r.id)),
    ).toEqual(['en1993-yield-strength', 'en1993-hot-formed-i-summary']);
  });

  test('round-trips URL hashes and seeded input overrides safely', () => {
    expect(reportHashHref('en1993-hot-formed-i-summary')).toBe(
      '#en1993-hot-formed-i-summary',
    );
    expect(
      reportHashHref('en1993-hot-formed-i-summary', {
        width: 191.3,
        grade: 355,
        ignored: Number.NaN,
      }),
    ).toBe('#en1993-hot-formed-i-summary?width=191.3&grade=355');
    expect(readReportIdFromHash('#en1993-hot-formed-i-summary')).toBe(
      'en1993-hot-formed-i-summary',
    );
    expect(
      readReportIdFromHash(
        '#en1993-hot-formed-i-summary?width=191.3&grade=355',
      ),
    ).toBe('en1993-hot-formed-i-summary');
    expect(readReportIdFromHash('')).toBeUndefined();
    expect(readReportIdFromHash('#')).toBeUndefined();
    expect(readReportIdFromHash('#%E0%A4%A')).toBe('%E0%A4%A');

    expect(
      readInputOverridesFromUrl(
        '?report=demo&inputs=%7B%22a%22%3A10%2C%22b%22%3A20%7D&b=25',
        '#demo?b=30&c=4.5&bad=abc',
      ),
    ).toEqual({ a: 10, b: 30, c: 4.5 });
  });
});

describe('SSR rendering of CalculationWorkspace, WorkspaceSidebar, and CalculationApp', () => {
  test('renders CalculationWorkspace with custom brand and WorkspaceSidebar without throwing', () => {
    const html = renderToStaticMarkup(
      createElement(CalculationWorkspace, {
        brand: createElement(
          'span',
          { 'data-testid': 'custom-brand' },
          'ACME Structural',
        ),
        reportTitle: sampleCatalog[2].title,
        panel: null,
        onInputs: () => {},
        onClose: () => {},
        sidebar: createElement(WorkspaceSidebar, {
          reports: sampleCatalog,
          selected: sampleCatalog[2],
          onSelect: () => {},
        }),
        children: createElement(ReportPreview, {}),
      }),
    );

    expect(html).toContain('ACME Structural');
    expect(html).not.toContain('>CSO<');
    expect(html).toContain('cso-workspace-sidebar');
    expect(html).toContain('Filter calculations...');
    expect(html).toContain('Steel / Hot Rolled');
    expect(html).toContain('href="#en1993-hot-formed-i-summary"');
    expect(html).toContain('aria-current="page"');
    expect(html).toContain('BS EN 1993-1-1');
    expect(html).toContain('Governing standards');
    expect(html).toContain('Reports');
    expect(html).toContain('Shared');
    expect(html).toContain('Calculate to preview the report.');
  });

  test('organizes multi-discipline catalogs into sections, topics, clauses, and pinned disciplines', () => {
    const disciplines: readonly WorkspaceCatalogDiscipline[] = [
      {
        id: 'steel',
        label: 'Steel',
        shortLabel: 'Steel',
        railCode: 'EC3',
        code: 'EN 1993',
      },
      {
        id: 'concrete',
        label: 'Concrete',
        shortLabel: 'Conc',
        railCode: 'EC2',
        code: 'EN 1992',
      },
      {
        id: 'geometry',
        label: 'Geometry',
        shortLabel: 'Geom',
        railCode: '2D',
        code: 'Shared 2D',
        pinnedBottom: true,
      },
    ];

    const catalog: WorkspaceCatalogConfig<WorkspaceReportItem> = {
      disciplines,
      classify: (report) => {
        if (report.id === 'square-section-properties') {
          return {
            report,
            disciplineId: 'geometry',
            layer: 'primary',
            sectionKey: 'solid',
            sectionLabel: 'Solid Shapes',
            shortLabel: 'Square',
          };
        }
        if (report.kind === 'shared') {
          return {
            report,
            disciplineId: 'steel',
            layer: 'reference',
            sectionKey: 'clauses',
            sectionLabel: 'EN 1993 Clauses',
            shortLabel: report.title,
            badge: '1-1',
          };
        }
        return {
          report,
          disciplineId: 'steel',
          layer: 'primary',
          sectionKey: 'i-section',
          sectionLabel: 'Hot-rolled I-section',
          sectionIcon: 'i-beam',
          topicKey: 'summaries',
          topicLabel: 'Summaries',
          shortLabel: 'Yield strength summary',
          topicItemLabel: 'Hot-rolled I-section',
        };
      },
      renderIcon: (key) =>
        createElement('span', { 'data-icon': key, 'aria-hidden': 'true' }),
      railGrowthHint: 'Additional disciplines appear here',
    };

    const organized = organizeWorkspaceCatalog(sampleCatalog, catalog);
    // Concrete has no items yet so only Steel + Geometry appear in canonical order
    expect(organized.disciplines.map((d) => d.discipline.id)).toEqual([
      'steel',
      'geometry',
    ]);

    const steel = organized.byDisciplineId.get('steel');
    expect(steel?.totalCount).toBe(3);
    expect(steel?.hasSections).toBe(true);
    expect(steel?.hasTopics).toBe(true);
    expect(steel?.hasClauses).toBe(true);
    expect(steel?.sections[0]?.label).toBe('Hot-rolled I-section');
    expect(steel?.clauses[0]?.items.map((item) => item.report.id)).toEqual([
      'en1993-yield-strength',
      'en1993-internal-plate-reduction',
    ]);

    const geometry = organized.byDisciplineId.get('geometry');
    expect(geometry?.totalCount).toBe(1);
    expect(geometry?.hasSections).toBe(true);
    expect(geometry?.hasClauses).toBe(false);
    expect(geometry?.hasTopics).toBe(false);

    const steelHtml = renderToStaticMarkup(
      createElement(WorkspaceSidebar, {
        reports: sampleCatalog,
        selected: sampleCatalog[2],
        onSelect: () => {},
        catalog,
      }),
    );
    expect(steelHtml).toContain('aria-label="Engineering disciplines"');
    expect(steelHtml).toContain('EC3');
    expect(steelHtml).toContain('2D');
    expect(steelHtml).toContain('EN 1993');
    expect(steelHtml).toContain('Sections');
    expect(steelHtml).toContain('Topics');
    expect(steelHtml).toContain('Clauses');
    expect(steelHtml).toContain('Hot-rolled I-section');
    expect(steelHtml).toContain('Yield strength summary');
    expect(steelHtml).toContain('data-icon="i-beam"');
    expect(steelHtml).toContain('aria-current="page"');
    expect(steelHtml).not.toContain('Concrete');

    // Single-layer discipline omits redundant Sections/Topics/Clauses tablist
    const geometryHtml = renderToStaticMarkup(
      createElement(WorkspaceSidebar, {
        reports: sampleCatalog,
        selected: sampleCatalog[3],
        onSelect: () => {},
        catalog,
      }),
    );
    expect(geometryHtml).toContain('Solid Shapes');
    expect(geometryHtml).toContain('Square');
    expect(geometryHtml).not.toContain('role="tablist"');
  });

  test('renders CalculationApp safely during SSR', () => {
    const appHtml = renderToStaticMarkup(
      createElement(CalculationApp, {
        brand: 'Structural Library',
        navigation: 'sidebar',
        liveReload: false,
        preferDefaultRun: true,
        checksActions: createElement('a', { href: '/changes' }, 'See Changes'),
      }),
    );
    expect(appHtml).toContain('Structural Library');
    expect(appHtml).toContain('cso-workspace-sidebar');
    expect(appHtml).not.toContain('Search…');
    expect(appHtml).toContain('data-slot="page-search"');
    expect(appHtml).toContain('id="page-search"');
    expect(appHtml).toContain('id="pdf"');
    expect(appHtml).toContain('id="checks"');
    expect(appHtml).toContain('Source-to-document');
    expect(appHtml).toContain('See Changes');
    expect(appHtml).not.toContain('Independent reference');
    expect(appHtml).not.toContain('PDF layout');
    expect(appHtml).not.toContain('Human inspection');
    expect(appHtml).not.toContain('WIP');
    expect(appHtml).not.toContain('review pending');
  });

  test('renders custom workspace surfaces grouped under parent disciplines and inside persistent CalculationApp chrome', () => {
    const disciplines: readonly WorkspaceCatalogDiscipline[] = [
      {
        id: 'primary-disc',
        label: 'Primary',
        shortLabel: 'Prim',
        railCode: 'D1',
        code: 'Standard 1',
      },
      {
        id: 'shared-disc',
        label: 'Shared',
        shortLabel: 'Shrd',
        railCode: '2D',
        pinnedBottom: true,
      },
    ];

    const buildCatalog = <
      Report extends WorkspaceReportItem,
    >(): WorkspaceCatalogConfig<Report> => ({
      disciplines,
      classify: (report) => ({
        report,
        disciplineId:
          report.id === 'square-section-properties'
            ? 'shared-disc'
            : 'primary-disc',
        layer: report.kind === 'shared' ? 'reference' : 'primary',
        sectionKey: 'group-a',
        sectionLabel: 'Group A',
        shortLabel: report.title,
      }),
    });
    const catalog = buildCatalog<WorkspaceReportItem>();

    const surfaces: readonly WorkspaceCustomSurface[] = [
      {
        id: 'matrix',
        label: 'Catalog Matrix',
        shortLabel: 'Matrix',
        railCode: '⊞',
        code: 'Standard 1',
        parentDisciplineId: 'primary-disc',
        count: 19,
        breadcrumb: 'Primary / Catalog Matrix',
        title: 'Series Alpha',
        headerActions: createElement(
          'button',
          { type: 'button', id: 'surface-export' },
          'Export Data',
        ),
        renderSidebar: () =>
          createElement(
            'div',
            { 'data-testid': 'matrix-sidebar' },
            'Matrix Sidebar Items',
          ),
        renderMain: () =>
          createElement(
            'div',
            { 'data-testid': 'matrix-canvas' },
            'Matrix Main Canvas',
          ),
      },
      {
        id: 'utilities',
        label: 'Utilities',
        shortLabel: 'Util',
        railCode: 'UT',
        pinnedBottom: true,
        renderSidebar: () => createElement('div', null, 'Utilities Sidebar'),
        renderMain: () => createElement('div', null, 'Utilities Canvas'),
      },
    ];

    const inactiveHtml = renderToStaticMarkup(
      createElement(WorkspaceSidebar, {
        reports: sampleCatalog,
        selected: sampleCatalog[2],
        onSelect: () => {},
        catalog,
        surfaces,
      }),
    );
    expect(inactiveHtml).toContain('data-slot="rail-discipline-group"');
    expect(inactiveHtml).toContain('data-discipline-id="primary-disc"');
    expect(inactiveHtml).toContain('data-slot="rail-surface-button"');
    expect(inactiveHtml).toContain('data-surface-id="matrix"');
    expect(inactiveHtml).toContain('data-surface-id="utilities"');
    expect(inactiveHtml).toContain(
      'aria-label="Catalog Matrix (Standard 1) (19)"',
    );
    expect(inactiveHtml).not.toContain('Matrix Sidebar Items');

    const activeSidebarHtml = renderToStaticMarkup(
      createElement(WorkspaceSidebar, {
        reports: sampleCatalog,
        selected: sampleCatalog[2],
        onSelect: () => {},
        catalog,
        surfaces,
        activeSurfaceId: 'matrix',
      }),
    );
    expect(activeSidebarHtml).toContain('Matrix Sidebar Items');
    expect(activeSidebarHtml).not.toContain('Filter Primary / all…');

    const appCatalog: NonNullable<CalculationAppProps['catalog']> = {
      disciplines,
      classify: (report) => ({
        report,
        disciplineId:
          report.id === 'square-section-properties'
            ? 'shared-disc'
            : 'primary-disc',
        layer: report.kind === 'shared' ? 'reference' : 'primary',
        sectionKey: 'group-a',
        sectionLabel: 'Group A',
        shortLabel: report.title,
      }),
    };

    const activeAppHtml = renderToStaticMarkup(
      createElement(CalculationApp, {
        brand: 'Workspace Brand',
        catalog: appCatalog,
        surfaces,
        activeSurfaceId: 'matrix',
        liveReload: false,
      }),
    );
    expect(activeAppHtml).toContain('Workspace Brand');
    expect(activeAppHtml).toContain('cso-workspace-toolbar');
    expect(activeAppHtml).toContain('cso-workspace-sidebar');
    expect(activeAppHtml).toContain('Primary / Catalog Matrix /');
    expect(activeAppHtml).toContain('Series Alpha');
    expect(activeAppHtml).toContain('id="surface-export"');
    expect(activeAppHtml).toContain('Export Data');
    expect(activeAppHtml).toContain('Matrix Sidebar Items');
    expect(activeAppHtml).toContain('Matrix Main Canvas');
    expect(activeAppHtml).toContain('aria-label="Catalog Matrix"');
    expect(activeAppHtml).not.toContain('>Inputs<');
    expect(activeAppHtml).not.toContain('>API<');
    expect(activeAppHtml).not.toContain('id="pdf"');
    expect(activeAppHtml).not.toContain('id="checks"');
    expect(activeAppHtml).not.toContain('id="page-search"');

    const hiddenInputsWorkspaceHtml = renderToStaticMarkup(
      createElement(CalculationWorkspace, {
        reportTitle: 'Custom Surface',
        panel: null,
        hideInputsButton: true,
        onClose: () => {},
        beforeInputs: createElement('button', { type: 'button' }, 'Custom'),
        children: createElement('div', null, 'Body'),
      }),
    );
    expect(hiddenInputsWorkspaceHtml).toContain('Custom');
    expect(hiddenInputsWorkspaceHtml).not.toContain('>Inputs<');
  });
});

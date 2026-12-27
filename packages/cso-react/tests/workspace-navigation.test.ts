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
  ReportPreview,
  readReportIdFromHash,
  reportHashHref,
  resolveNavigationMode,
  type WorkspaceNavSection,
  type WorkspaceReportItem,
  WorkspaceSidebar,
} from '@cs-object/react/workspace';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, test } from 'vitest';
import { ReportPreview as InternalReportPreview } from '../src/workspace/ReportPreview.tsx';
import {
  clearWorkspaceCaches,
  setCachedWorkspacePreviewHtml,
} from '../src/workspace/run-cache.ts';

const sampleCatalog: readonly WorkspaceReportItem[] = [
  {
    id: 'material-yield-strength',
    title: 'Standard 10025 nominal yield strength',
    group: 'shared/thermal/material',
    standards: ['ISO 10025-2', 'ISO 10025-3'],
    tags: ['material', 'grade-355'],
    description: 'Thickness-stepped nominal minimum yield strength.',
    kind: 'shared',
  },
  {
    id: 'plate-buckling-reduction',
    title: 'Part 1-5 internal compression element reduction',
    group: 'shared/thermal/plates',
    standards: ['ISO 1993-1-5'],
    tags: ['plate', 'buckling'],
    description:
      'Effective width and reduction factor rho for internal plates.',
    kind: 'shared',
  },
  {
    id: 'profile-summary',
    title: 'Primary profile section summary',
    shortTitle: 'Section & material summary',
    group: 'structural/rolled',
    standards: ['ISO 1993-1-1', 'ISO 10025-2'],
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
  test('exposes the full workspace framework API without leaking into root entry or retaining removed catalog helpers', () => {
    expect(typeof workspace.CalculationApp).toBe('function');
    expect(typeof workspace.CalculationWorkspace).toBe('function');
    expect(typeof workspace.WorkspaceReportMenu).toBe('function');
    expect(typeof workspace.WorkspaceSidebar).toBe('function');
    expect('WorkspaceCommandPalette' in workspace).toBe(false);
    expect('organizeWorkspaceCatalog' in workspace).toBe(false);
    expect(typeof workspace.WorkspaceInputs).toBe('function');
    expect(typeof workspace.WorkspaceEmpty).toBe('function');
    expect(typeof workspace.ReportPreview).toBe('function');
    expect(typeof workspace.resolveNavigationMode).toBe('function');
    expect(typeof workspace.filterAndGroupReports).toBe('function');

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
        [{ id: 'single-grouped', title: 'Single', group: 'structural/rolled' }],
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
  test('formats path-like group slugs domain-agnostically while preserving human-authored labels', () => {
    expect(formatGroupLabel('shared/thermal/plates')).toBe(
      'Shared / Thermal / Plates',
    );
    expect(formatGroupLabel('shared/en1993/plates')).toBe(
      'Shared / En1993 / Plates',
    );
    expect(formatGroupLabel('structural/hot_rolled')).toBe(
      'Structural / Hot Rolled',
    );
    expect(formatGroupLabel('Part 1 — Buckling')).toBe('Part 1 — Buckling');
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
    expect(matchesReportQuery(plate, 'plate-buckling')).toBe(true);
    expect(matchesReportQuery(plate, 'shared/thermal/plates')).toBe(true);
    expect(matchesReportQuery(plate, 'ISO 1993-1-5')).toBe(true);
    expect(matchesReportQuery(plate, 'plate buckling')).toBe(true);
    expect(matchesReportQuery(plate, 'Effective width rho')).toBe(true);
    expect(matchesReportQuery(plate, 'plate concrete')).toBe(false);
    expect(matchesReportQuery(sampleCatalog[2], 'material summary')).toBe(true);
  });

  test('filters by query and kind and groups preserving catalog order', () => {
    const allGroups = filterAndGroupReports([
      ...sampleCatalog,
      { id: 'ungrouped-report', title: 'Ungrouped check' },
    ]);
    expect(allGroups.map((group) => group.value)).toEqual([
      'shared/thermal/material',
      'shared/thermal/plates',
      'structural/rolled',
      'shared/geometry/sections',
      DEFAULT_GROUP_ID,
    ]);

    const sharedOnly = filterAndGroupReports(sampleCatalog, { kind: 'shared' });
    expect(sharedOnly.flatMap((group) => group.items.map((r) => r.id))).toEqual(
      ['material-yield-strength', 'plate-buckling-reduction'],
    );

    const reportsOnly = filterAndGroupReports(sampleCatalog, {
      kind: 'report',
    });
    expect(
      reportsOnly.flatMap((group) => group.items.map((r) => r.id)),
    ).toEqual(['profile-summary', 'square-section-properties']);

    const standardSearch = filterAndGroupReports(sampleCatalog, {
      query: '10025-2',
    });
    expect(
      standardSearch.flatMap((group) => group.items.map((r) => r.id)),
    ).toEqual(['material-yield-strength', 'profile-summary']);
  });

  test('round-trips URL hashes and strips optional hash query suffixes safely', () => {
    expect(reportHashHref('profile-summary')).toBe('#profile-summary');
    expect(readReportIdFromHash('#profile-summary')).toBe('profile-summary');
    expect(readReportIdFromHash('#profile-summary?width=191.3&grade=355')).toBe(
      'profile-summary',
    );
    expect(readReportIdFromHash('')).toBeUndefined();
    expect(readReportIdFromHash('#')).toBeUndefined();
    expect(readReportIdFromHash('#%E0%A4%A')).toBe('%E0%A4%A');
  });
});

describe('SSR rendering of CalculationWorkspace, WorkspaceSidebar, and CalculationApp', () => {
  test('renders zero-config CalculationWorkspace and WorkspaceSidebar cleanly without a rail or Base UI scroll-area', () => {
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
    expect(html).toContain('data-slot="sidebar-scroller"');
    expect(html).not.toContain('data-slot="workspace-rail"');
    expect(html).not.toContain('data-slot="scroll-area"');
    expect(html).toContain('Filter calculations...');
    expect(html).toContain('Structural / Rolled');
    expect(html).toContain('href="#profile-summary"');
    expect(html).toContain('aria-current="page"');
    expect(html).toContain('ISO 1993-1-1');
    expect(html).toContain('Governing standards');
    expect(html).toContain('Reports');
    expect(html).toContain('Shared');
    expect(html).toContain('Calculate to preview the report.');
  });

  test('renders unified WorkspaceNavSection rail with collapsible tree sections, headerSlot, grouped surfaces, and pinned bottom section', () => {
    const sections: readonly WorkspaceNavSection<WorkspaceReportItem>[] = [
      {
        kind: 'reports',
        id: 'primary-disc',
        label: 'Primary',
        shortLabel: 'Sheets',
        railCode: 'D1',
        code: 'Standard 1',
        headerSlot: createElement(
          'div',
          { 'data-testid': 'region-header-slot' },
          'Region Picker',
        ),
        searchPlaceholder: 'Search sheets or tables…',
        treeSections: [
          {
            id: 'members',
            label: 'Members',
            defaultOpen: true,
            groups: [
              {
                id: 'profile-a',
                label: 'Profile A',
                icon: createElement('span', {
                  'data-icon': 'i-beam',
                  'aria-hidden': 'true',
                }),
                badge: 'ALT',
                badgeTone: 'accent',
                items: [
                  {
                    report: sampleCatalog[2],
                    label: 'Yield strength summary',
                    badge: 'ALT',
                    badgeTone: 'accent',
                  },
                ],
              },
            ],
          },
          {
            id: 'clauses',
            label: 'Clauses & Data',
            defaultOpen: false,
            items: [
              { report: sampleCatalog[0], label: 'Nominal yield strength' },
              { report: sampleCatalog[1], label: 'Plate buckling reduction' },
            ],
          },
        ],
      },
      {
        kind: 'surface',
        id: 'matrix',
        label: 'Catalog Matrix',
        shortLabel: 'Matrix',
        railCode: '⊞',
        code: 'Standard 1',
        parentId: 'primary-disc',
        count: 20,
        breadcrumb: 'Primary / Catalog Matrix',
        title: 'Series Alpha',
        headerSlot: createElement(
          'div',
          { 'data-testid': 'region-header-slot' },
          'Region Picker',
        ),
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
        kind: 'reports',
        id: 'shared-disc',
        label: 'Shared Geometry',
        shortLabel: 'Geom',
        railCode: '2D',
        pinnedBottom: true,
        groups: [
          {
            id: 'solid',
            label: 'Solid Shapes',
            items: [{ report: sampleCatalog[3], label: 'Square' }],
          },
        ],
      },
    ];

    const inactiveHtml = renderToStaticMarkup(
      createElement(WorkspaceSidebar, {
        reports: sampleCatalog,
        selected: sampleCatalog[2],
        onSelect: () => {},
        sections,
      }),
    );
    expect(inactiveHtml).toContain('aria-label="Workspace sections"');
    expect(inactiveHtml).toContain('w-[296px]');
    expect(inactiveHtml).toContain('w-[46px]');
    expect(inactiveHtml).toContain('data-slot="rail-section-group"');
    expect(inactiveHtml).toContain('data-section-id="primary-disc"');
    expect(inactiveHtml).toContain('data-section-id="matrix"');
    expect(inactiveHtml).toContain('data-section-id="shared-disc"');
    expect(inactiveHtml).toContain(
      'aria-label="Catalog Matrix (Standard 1) (20)"',
    );
    expect(inactiveHtml).toContain('data-testid="region-header-slot"');
    expect(inactiveHtml).toContain('Members');
    expect(inactiveHtml).toContain('Clauses &amp; Data');
    expect(inactiveHtml).toContain('Profile A');
    expect(inactiveHtml).toContain('Yield strength summary');
    expect(inactiveHtml).toContain('data-icon="i-beam"');
    expect(inactiveHtml).toContain('aria-current="page"');
    expect(inactiveHtml).not.toContain('role="tablist"');
    expect(inactiveHtml).not.toContain('-left-1');
    expect(inactiveHtml).not.toContain('Matrix Sidebar Items');
    // Collapsed tree section does not render its items initially
    expect(inactiveHtml).not.toContain('Nominal yield strength');

    const activeSidebarHtml = renderToStaticMarkup(
      createElement(WorkspaceSidebar, {
        reports: sampleCatalog,
        selected: sampleCatalog[2],
        onSelect: () => {},
        sections,
        activeSurfaceId: 'matrix',
      }),
    );
    expect(activeSidebarHtml).toContain('Matrix Sidebar Items');
    expect(activeSidebarHtml).toContain('data-testid="region-header-slot"');

    const buildNavSections: NonNullable<
      CalculationAppProps['buildNavSections']
    > = () =>
      sections as unknown as WorkspaceNavSection<
        Parameters<
          NonNullable<CalculationAppProps['buildNavSections']>
        >[0][number]
      >[];

    const activeAppHtml = renderToStaticMarkup(
      createElement(CalculationApp, {
        brand: 'Workspace Brand',
        buildNavSections,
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

    const bannerAppHtml = renderToStaticMarkup(
      createElement(CalculationApp, {
        brand: 'Structural Library',
        navigation: 'sidebar',
        liveReload: false,
        preferDefaultRun: true,
        banner: createElement(
          'div',
          { 'data-slot': 'custom-banner' },
          'Custom notice',
        ),
        checksActions: createElement('a', { href: '/changes' }, 'See Changes'),
      }),
    );
    expect(bannerAppHtml).toContain('Structural Library');
    expect(bannerAppHtml).toContain('data-slot="custom-banner"');
    expect(bannerAppHtml).toContain('Custom notice');
    expect(bannerAppHtml).toContain('See Changes');
    expect(bannerAppHtml).toContain('data-slot="page-search"');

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

  test('renders WorkspaceNavItem subGroup micro-labels, separatorBefore dividers, shortTitle defaults, and ReportPreview title', () => {
    const reports: readonly WorkspaceReportItem[] = [
      {
        id: 'calc-props',
        title: 'Standard: Profile gross properties',
        shortTitle: 'Gross properties',
      },
      {
        id: 'calc-eff',
        title: 'Standard: Profile effective compression',
        shortTitle: 'Effective area (compression)',
      },
      {
        id: 'calc-comp',
        title: 'Standard: Profile compression resistance',
        shortTitle: 'Compression & buckling',
      },
      {
        id: 'calc-fire',
        title: 'Standard: Profile detailing and fire properties',
        shortTitle: 'Detailing & fire',
      },
    ];
    const sections: readonly WorkspaceNavSection<WorkspaceReportItem>[] = [
      {
        kind: 'reports',
        id: 'primary',
        label: 'Primary',
        shortLabel: 'Sheets',
        railCode: 'P1',
        groups: [
          {
            id: 'group-1',
            label: 'Profile',
            items: [
              { report: reports[0], subGroup: 'Section' },
              { report: reports[1], subGroup: 'Section' },
              { report: reports[2], subGroup: 'Resistances' },
              { report: reports[3], separatorBefore: true },
            ],
          },
        ],
      },
    ];

    const html = renderToStaticMarkup(
      createElement(WorkspaceSidebar, {
        reports,
        selected: reports[0],
        onSelect: () => {},
        sections,
      }),
    );

    // Renders contiguous subGroup micro-labels once per run, not per item
    expect(html.match(/data-slot="nav-subgroup-label"/g)).toHaveLength(2);
    expect(html).toContain('>Section<');
    expect(html).toContain('>Resistances<');
    // Renders hairline separator before trailing item
    expect(html.match(/data-slot="nav-item-separator"/g)).toHaveLength(1);
    expect(html).toContain('<hr');
    // Defaults item label to report.shortTitle when item.label is omitted
    expect(html).toContain('Gross properties');
    expect(html).toContain('Effective area (compression)');
    expect(html).toContain('Compression &amp; buckling');
    expect(html).toContain('Detailing &amp; fire');
    // Keeps full report.title in tooltip attribute
    expect(html).toContain('title="Standard: Profile gross properties"');

    // ReportPreview iframe uses full report title and falls back to "Formula sheet"
    const cachedHtmlUrl = '/api/runs/test-preview-title/report.html';
    setCachedWorkspacePreviewHtml(cachedHtmlUrl, {
      html: '<article>ok</article>',
      outline: [],
    });
    try {
      const titledPreviewHtml = renderToStaticMarkup(
        createElement(InternalReportPreview, {
          htmlUrl: cachedHtmlUrl,
          title: 'Standard: Profile gross properties',
        }),
      );
      expect(titledPreviewHtml).toContain(
        'title="Standard: Profile gross properties"',
      );
      const defaultPreviewHtml = renderToStaticMarkup(
        createElement(InternalReportPreview, {
          htmlUrl: cachedHtmlUrl,
        }),
      );
      expect(defaultPreviewHtml).toContain('title="Formula sheet"');
    } finally {
      clearWorkspaceCaches();
    }
  });
});

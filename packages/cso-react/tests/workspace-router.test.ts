import {
  applyQueryInputOverrides,
  CalculationApp,
  diffInputValuesFromDefaults,
  extractSheetOutline,
  findOutlineTarget,
  KEY_RESULTS_OUTLINE_ID,
  type PathWorkspaceRouterCodec,
  SheetOutlineMenu,
  SheetOutlineRail,
  useHashWorkspaceRouter,
  usePathWorkspaceRouter,
  type WorkspaceCustomSurface,
  type WorkspaceLocation,
  type WorkspaceReportItem,
  WorkspaceSidebar,
} from '@cs-object/react/workspace';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, test } from 'vitest';
import {
  formatHashWorkspaceLocation,
  isPlainLeftClick,
  parseHashWorkspaceLocation,
} from '../src/workspace/router.ts';

const numericInputs = [
  {
    name: 'depth',
    numericType: 'float' as const,
    default: 450,
    bounds: { gt: 0, le: 2000 },
  },
  {
    name: 'grade',
    numericType: 'int' as const,
    default: 355,
    choices: [{ value: 235 }, { value: 275 }, { value: 355 }, { value: 460 }],
  },
  {
    name: 'offset',
    numericType: 'float' as const,
    default: 0,
  },
  {
    name: 'count',
    numericType: 'int' as const,
    default: 2,
    bounds: { ge: 1, lt: 10 },
  },
];

describe('ADR-0005 strict URL query input parsing and default-diff serialization', () => {
  test('applies valid query params and classifies unknown, invalid, choice, and bounds issues', () => {
    const base = {
      depth: '450.0',
      grade: '355',
      offset: '0.0',
      count: '2',
    };

    const result = applyQueryInputOverrides(
      numericInputs,
      base,
      {
        depth: '300',
        grade: '355.0', // float token rejected for int per ADR-0005
        count: '10', // violates strict lt: 10
        offset: '-0.0',
        bogus: '42', // unknown
        host_mode: 'alt', // reserved
      },
      { reservedKeys: new Set(['host_mode']) },
    );

    expect(result.values).toEqual({
      depth: '300.0',
      grade: '355',
      offset: '-0.0',
      count: '2',
    });
    expect(result.appliedKeys).toEqual(['depth', 'offset']);
    expect(
      result.issues.map((i) => ({ key: i.key, reason: i.reason })),
    ).toEqual([
      { key: 'grade', reason: 'invalid' },
      { key: 'count', reason: 'bounds' },
      { key: 'bogus', reason: 'unknown' },
    ]);
  });

  test('rejects NaN, Infinity, non-decimal tokens, unsafe integers, and disallowed choices', () => {
    const base = {
      depth: '450.0',
      grade: '355',
      offset: '0.0',
      count: '2',
    };

    const badTokens = [
      'NaN',
      'Infinity',
      '-Infinity',
      '0x10',
      '1_000',
      'abc',
      '',
      '9007199254740993',
    ];
    for (const token of badTokens) {
      const res = applyQueryInputOverrides(numericInputs, base, {
        depth: token,
      });
      expect(res.appliedKeys, `token "${token}" should be rejected`).toEqual(
        [],
      );
      expect(res.issues[0]?.reason).toBe('invalid');
    }

    const badChoice = applyQueryInputOverrides(numericInputs, base, {
      grade: '300',
    });
    expect(badChoice.appliedKeys).toEqual([]);
    expect(badChoice.issues).toEqual([
      expect.objectContaining({ key: 'grade', reason: 'choice' }),
    ]);

    // Accepts large float with explicit exponent syntax per ADR-0005
    const largeFloat = applyQueryInputOverrides(numericInputs, base, {
      offset: '1e20',
    });
    expect(largeFloat.appliedKeys).toEqual(['offset']);
    expect(largeFloat.issues).toEqual([]);
    expect(largeFloat.values.offset).toBe('1e+20');

    // Deduplicates repeated URLSearchParams entries (last value wins) and blocks prototype keys
    const repeated = new URLSearchParams('depth=abc&depth=500&__proto__=1');
    const dedupRes = applyQueryInputOverrides(numericInputs, base, repeated);
    expect(dedupRes.values.depth).toBe('500.0');
    expect(dedupRes.appliedKeys).toEqual(['depth']);
    expect(dedupRes.issues).toEqual([]);
  });

  test('diffInputValuesFromDefaults emits only non-default canonical values', () => {
    expect(
      diffInputValuesFromDefaults(numericInputs, {
        depth: '450.0',
        grade: '355',
        offset: '0.0',
        count: '2',
      }),
    ).toEqual({});

    expect(
      diffInputValuesFromDefaults(numericInputs, {
        depth: '310.4',
        grade: '275',
        offset: '-0.0',
        count: '2',
      }),
    ).toEqual({
      depth: '310.4',
      grade: '275',
      offset: '-0.0',
    });

    // Safe integer float formats cleanly without trailing .0, unsafe integer float keeps exponent
    expect(
      diffInputValuesFromDefaults(numericInputs, {
        depth: '460.0',
        grade: '355',
        offset: '1e+16',
        count: '2',
      }),
    ).toEqual({
      depth: '460',
      offset: '1e+16',
    });
  });
});

describe('WorkspaceRouter hash & path codecs and native <a href> rendering', () => {
  test('hash router parses report + query params and keeps #reportId intact without anchor corruption', () => {
    expect(
      parseHashWorkspaceLocation({
        pathname: '/',
        search: '',
        hash: '#beam-check?depth=300&grade=355',
      }),
    ).toEqual({
      kind: 'report',
      reportId: 'beam-check',
      inputs: { depth: '300', grade: '355' },
    });

    expect(
      parseHashWorkspaceLocation({
        pathname: '/',
        search: '?report=plate-check&depth=250',
        hash: '',
      }),
    ).toEqual({
      kind: 'report',
      reportId: 'plate-check',
      inputs: { depth: '250' },
    });

    // Anchor does NOT overwrite #reportId in hash-router mode
    expect(
      formatHashWorkspaceLocation({
        kind: 'report',
        reportId: 'beam-check',
        inputs: { depth: '300' },
        anchor: 'cso-section-2',
      }),
    ).toBe('#beam-check?depth=300');

    expect(
      isPlainLeftClick({
        defaultPrevented: false,
        button: 0,
        metaKey: false,
        ctrlKey: false,
        shiftKey: false,
        altKey: false,
      }),
    ).toBe(true);
    expect(
      isPlainLeftClick({
        defaultPrevented: false,
        button: 0,
        metaKey: true,
        ctrlKey: false,
        shiftKey: false,
        altKey: false,
      }),
    ).toBe(false);
    expect(
      isPlainLeftClick({
        defaultPrevented: false,
        button: 1,
        metaKey: false,
        ctrlKey: false,
        shiftKey: false,
        altKey: false,
      }),
    ).toBe(false);
  });

  test('usePathWorkspaceRouter upgrades legacy URLs on initial SSR/mount and passes canonical hrefs through CalculationApp', () => {
    const codec: PathWorkspaceRouterCodec = {
      parse: (url): WorkspaceLocation => {
        if (url.pathname.startsWith('/surfaces/')) {
          return {
            kind: 'surface',
            surfaceId: url.pathname.slice('/surfaces/'.length),
            path: url.pathname,
          };
        }
        const reportId = url.pathname.startsWith('/reports/')
          ? url.pathname.slice('/reports/'.length)
          : undefined;
        const anchor = url.hash.length > 1 ? url.hash.slice(1) : undefined;
        return {
          kind: 'report',
          ...(reportId ? { reportId } : {}),
          ...(anchor ? { anchor } : {}),
        };
      },
      format: (loc) => {
        if (loc.kind === 'surface') {
          return loc.path ?? `/surfaces/${loc.surfaceId}`;
        }
        const base = loc.reportId ? `/reports/${loc.reportId}` : '/';
        return loc.anchor ? `${base}#${loc.anchor}` : base;
      },
      upgradeLegacy: (url) => {
        if (url.pathname === '/' && url.hash === '#legacy-report') {
          return '/reports/legacy-report';
        }
        return undefined;
      },
    };

    let capturedLocation: WorkspaceLocation | undefined;
    let capturedHref: string | undefined;

    function PathHarness({ initialUrl }: { readonly initialUrl: string }) {
      const router = usePathWorkspaceRouter(codec, { initialUrl });
      capturedLocation = router.location;
      capturedHref = router.buildHref({
        kind: 'report',
        reportId: 'alpha',
        anchor: 'cso-key-results',
      });
      return createElement(CalculationApp, {
        brand: 'Router Harness',
        router,
        liveReload: false,
      });
    }

    const html = renderToStaticMarkup(
      createElement(PathHarness, { initialUrl: '/#legacy-report' }),
    );
    expect(html).toContain('Router Harness');
    expect(capturedLocation).toEqual({
      kind: 'report',
      reportId: 'legacy-report',
    });
    expect(capturedHref).toBe('/reports/alpha#cso-key-results');

    // Hash router hook works cleanly in SSR as well
    let hashHref: string | undefined;
    function HashHarness() {
      const router = useHashWorkspaceRouter({
        defaultReportId: 'alpha',
        initialUrl: '/#alpha',
      });
      hashHref = router.buildHref({ kind: 'report', reportId: 'beta' });
      return createElement('div', null, router.location.kind);
    }
    expect(renderToStaticMarkup(createElement(HashHarness))).toContain(
      'report',
    );
    expect(hashHref).toBe('#beta');
  });

  test('renders native <a href> on sidebar reports, rail custom surfaces with href, and outline links', () => {
    const reports: readonly WorkspaceReportItem[] = [
      { id: 'alpha', title: 'Alpha Report', group: 'Primary' },
      { id: 'beta', title: 'Beta Report', group: 'Primary' },
    ];
    const surfaces: readonly WorkspaceCustomSurface[] = [
      {
        id: 'matrix',
        label: 'Matrix View',
        shortLabel: 'Matrix',
        railCode: 'MX',
        href: '/surfaces/matrix',
        parentDisciplineId: 'primary',
        renderSidebar: () => createElement('div', null, 'Matrix Sidebar'),
        renderMain: () => createElement('div', null, 'Matrix Main'),
      },
    ];
    const html = renderToStaticMarkup(
      createElement(WorkspaceSidebar, {
        reports,
        selected: reports[0],
        onSelect: () => {},
        buildReportHref: (report) => `/reports/${report.id}`,
        catalog: {
          disciplines: [
            {
              id: 'primary',
              label: 'Primary',
              shortLabel: 'Prim',
              railCode: 'P1',
            },
          ],
          classify: (report) => ({
            report,
            disciplineId: 'primary',
            layer: 'primary',
            sectionKey: 'grp',
            sectionLabel: 'Group',
          }),
        },
        surfaces,
      }),
    );

    expect(html).toContain('href="/reports/alpha"');
    expect(html).toContain('href="/reports/beta"');
    expect(html).toContain('<a href="/surfaces/matrix"');
    expect(html).toContain('data-slot="rail-surface-button"');

    const outlineEntries = [
      {
        id: 'cso-key-results',
        kind: 'key-results' as const,
        title: 'Key results',
        depth: 0,
      },
      {
        id: 'cso-section-1',
        kind: 'section' as const,
        number: '1',
        title: 'Geometry',
        depth: 0,
      },
    ];
    const railHtml = renderToStaticMarkup(
      createElement(SheetOutlineRail, {
        entries: outlineEntries,
        activeId: 'cso-key-results',
        onSelect: () => {},
        buildHref: (id) => `/reports/alpha#${id}`,
      }),
    );
    expect(railHtml).toContain('<a href="/reports/alpha#cso-key-results"');
    expect(railHtml).toContain('<a href="/reports/alpha#cso-section-1"');
    expect(railHtml).toContain('aria-current="location"');

    const menuHtml = renderToStaticMarkup(
      createElement(SheetOutlineMenu, {
        entries: outlineEntries,
        activeId: 'cso-section-1',
        onSelect: () => {},
        buildHref: (id) => `/reports/alpha#${id}`,
      }),
    );
    expect(menuHtml).toContain('id="sheet-outline-trigger"');
  });

  test('extractSheetOutline preserves explicit #cso-key-results id and findOutlineTarget resolves both forms', () => {
    const keyResultsEl = {
      getAttribute(name: string) {
        return name === 'id' ? 'cso-key-results' : null;
      },
      querySelector() {
        return null;
      },
    };
    const makeHeading = (id: string, title: string) => ({
      textContent: title,
      getAttribute() {
        return null;
      },
      setAttribute() {},
      querySelector() {
        return null;
      },
      closest() {
        return {
          getAttribute: (name: string) => (name === 'id' ? id : null),
          setAttribute() {},
        };
      },
    });
    const doc = {
      querySelectorAll(selector: string) {
        return selector === '.cso-section-heading'
          ? [makeHeading('sec-1', 'One'), makeHeading('sec-2', 'Two')]
          : [];
      },
      querySelector(selector: string) {
        return selector === '.cso-key-results' ? keyResultsEl : null;
      },
      getElementById(id: string) {
        return id === 'cso-key-results' ? keyResultsEl : null;
      },
    } as unknown as Document;

    const extracted = extractSheetOutline(doc);
    expect(extracted[0]?.id).toBe('cso-key-results');
    expect(findOutlineTarget(doc, 'cso-key-results')).toBe(keyResultsEl);
    expect(findOutlineTarget(doc, KEY_RESULTS_OUTLINE_ID)).toBe(keyResultsEl);
  });
});

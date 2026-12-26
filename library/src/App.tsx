import {
  CalculationApp,
  type PathWorkspaceRouterCodec,
  usePathWorkspaceRouter,
  type WorkspaceCustomSurface,
  type WorkspaceLocation,
  type WorkspaceReportLocation,
  type WorkspaceUrlParts,
} from '@cs-object/react/workspace';
import { Analytics } from '@vercel/analytics/react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { SectionSeriesId } from './catalog/api.ts';
import { SectionPresetPicker } from './catalog/SectionPresetPicker.tsx';
import { CalcChangesPage } from './history/CalcChangesPage.tsx';
import { ChangesIndexPage } from './history/ChangesIndexPage.tsx';
import { LIBRARY_ROUTE_INDEX } from './lib/browser-route-index.ts';
import { eurocodeCatalog } from './lib/eurocode-catalog.tsx';
import {
  buildCanonicalTablePath,
  DEFAULT_TABLE_MODE,
  DEFAULT_TABLE_SERIES,
  type LibraryRouteIndex,
  parseTablePathname,
  resolveLegacyTablesTarget,
  resolveLibraryRoute,
  upgradeLegacyClientUrl,
} from './lib/routes.ts';
import {
  type SeriesTableDrilldownPayload,
  type SeriesTableRouteTarget,
  SeriesTablesHeaderActions,
  SeriesTablesSidebar,
  SeriesTablesWorkspaceView,
  TOTAL_SECTION_SERIES_COUNT,
  useSeriesTablesState,
} from './tables/SeriesTablesPage.tsx';
import { isDesignBasisId, type TableModeId } from './tables/table-config.ts';

interface TableReturnContext {
  readonly reportId: string;
  readonly seriesId: SectionSeriesId;
  readonly seriesShortLabel: string;
  readonly mode: TableModeId;
  readonly href: string;
  readonly drilldownHadNonReservedInputs: boolean;
  readonly drilldownBasis?: string;
}

const RESERVED_REPORT_QUERY_PARAMS = ['basis'] as const;
const RESERVED_REPORT_QUERY_SET = new Set<string>(RESERVED_REPORT_QUERY_PARAMS);
const UNSAFE_QUERY_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function decodeHashAnchor(hash: string): string | undefined {
  if (!hash || hash.length <= 1) return undefined;
  const raw = hash.slice(1);
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

function readQueryRecord(search: string): Record<string, string> {
  const result: Record<string, string> = {};
  const trimmed = search.replace(/^\?/u, '').trim();
  if (!trimmed) return result;
  for (const [key, value] of new URLSearchParams(trimmed).entries()) {
    if (UNSAFE_QUERY_KEYS.has(key) || key === '__path') continue;
    result[key] = value;
  }
  return result;
}

function formatQueryRecord(
  params: Readonly<Record<string, string>> | undefined,
): string {
  if (!params) return '';
  const searchParams = new URLSearchParams();
  for (const key of Object.keys(params).sort()) {
    if (UNSAFE_QUERY_KEYS.has(key) || key === '__path') continue;
    const value = params[key];
    if (typeof value === 'string') {
      searchParams.set(key, value);
    }
  }
  return searchParams.toString();
}

function parseHrefToUrlParts(href: string): WorkspaceUrlParts {
  const origin =
    typeof window !== 'undefined' ? window.location.origin : 'http://localhost';
  const parsed = new URL(href, origin);
  return {
    pathname: parsed.pathname,
    search: parsed.search,
    hash: parsed.hash,
  };
}

function parseLibraryLocation(
  url: WorkspaceUrlParts,
  index: LibraryRouteIndex,
): WorkspaceLocation {
  const searchParams = new URLSearchParams(url.search.replace(/^\?/u, ''));
  const resolved = resolveLibraryRoute(url.pathname, searchParams, index);
  const query = readQueryRecord(url.search);
  const hasQuery = Object.keys(query).length > 0;
  const anchor = decodeHashAnchor(url.hash);

  switch (resolved.kind) {
    case 'home':
      return {
        kind: 'report',
        ...(hasQuery ? { inputs: query } : {}),
        ...(anchor ? { anchor } : {}),
      };
    case 'calc':
      return {
        kind: 'report',
        reportId: resolved.reportId,
        ...(hasQuery ? { inputs: query } : {}),
        ...(anchor ? { anchor } : {}),
      };
    case 'tables':
      return {
        kind: 'surface',
        surfaceId: 'tables',
        path: buildCanonicalTablePath(resolved.series, resolved.mode),
        ...(hasQuery ? { query } : {}),
      };
    case 'tables-index': {
      const legacy = resolveLegacyTablesTarget(url.search);
      const nextQuery: Record<string, string> = { ...legacy.extraQuery };
      if (legacy.basis) nextQuery.basis = legacy.basis;
      return {
        kind: 'surface',
        surfaceId: 'tables',
        path: buildCanonicalTablePath(legacy.series, legacy.mode),
        ...(Object.keys(nextQuery).length > 0 ? { query: nextQuery } : {}),
      };
    }
    case 'changes-index':
      return {
        kind: 'surface',
        surfaceId: 'changes-index',
        path: '/changes',
      };
    case 'calc-changes':
      return {
        kind: 'surface',
        surfaceId: 'calc-changes',
        path: resolved.changesPath,
      };
    case 'redirect':
      return parseLibraryLocation(
        parseHrefToUrlParts(resolved.location),
        index,
      );
    case 'not-found':
      return {
        kind: 'report',
        ...(hasQuery ? { inputs: query } : {}),
        ...(anchor ? { anchor } : {}),
      };
  }
}

function formatLibraryLocation(
  location: WorkspaceLocation,
  index: LibraryRouteIndex,
): string {
  if (location.kind === 'report') {
    const basePath = location.reportId
      ? (index.pathById.get(location.reportId) ?? '/')
      : '/';
    const qs = formatQueryRecord(location.inputs);
    const hash = location.anchor
      ? `#${encodeURIComponent(location.anchor)}`
      : '';
    return `${basePath}${qs ? `?${qs}` : ''}${hash}`;
  }

  if (location.surfaceId === 'tables') {
    const basePath =
      location.path ??
      buildCanonicalTablePath(DEFAULT_TABLE_SERIES, DEFAULT_TABLE_MODE);
    const qs = formatQueryRecord(location.query);
    return qs ? `${basePath}?${qs}` : basePath;
  }

  if (location.surfaceId === 'changes-index') {
    return '/changes';
  }

  if (location.surfaceId === 'calc-changes') {
    return location.path ?? '/changes';
  }

  const basePath = location.path ?? '/';
  const qs = formatQueryRecord(location.query);
  const hash = location.anchor ? `#${encodeURIComponent(location.anchor)}` : '';
  return `${basePath}${qs ? `?${qs}` : ''}${hash}`;
}

export function createLibraryRouterCodec(
  index: LibraryRouteIndex = LIBRARY_ROUTE_INDEX,
): PathWorkspaceRouterCodec {
  return {
    parse: (url) => parseLibraryLocation(url, index),
    format: (location) => formatLibraryLocation(location, index),
    upgradeLegacy: (url) => upgradeLegacyClientUrl(url, index),
  };
}

const libraryRouterCodec = createLibraryRouterCodec(LIBRARY_ROUTE_INDEX);

function isPlainLeftClick(event: {
  readonly defaultPrevented: boolean;
  readonly button: number;
  readonly metaKey: boolean;
  readonly ctrlKey: boolean;
  readonly shiftKey: boolean;
  readonly altKey: boolean;
}): boolean {
  return (
    !event.defaultPrevented &&
    event.button === 0 &&
    !event.metaKey &&
    !event.ctrlKey &&
    !event.shiftKey &&
    !event.altKey
  );
}

export default function App() {
  const router = usePathWorkspaceRouter(libraryRouterCodec);
  const location = router.location;
  const [lastTableReturn, setLastTableReturn] = useState<TableReturnContext>();
  const lastReportLocationRef = useRef<WorkspaceReportLocation | undefined>(
    location.kind === 'report' ? location : undefined,
  );
  if (location.kind === 'report') {
    lastReportLocationRef.current = location;
  }

  const isTablesActive =
    location.kind === 'surface' && location.surfaceId === 'tables';
  const isChangesIndex =
    location.kind === 'surface' && location.surfaceId === 'changes-index';
  const calcChangesReportId =
    location.kind === 'surface' &&
    location.surfaceId === 'calc-changes' &&
    location.path
      ? LIBRARY_ROUTE_INDEX.idByChangesPath.get(location.path)
      : undefined;

  const activeTableRouteTarget = useMemo<
    SeriesTableRouteTarget | undefined
  >(() => {
    if (!isTablesActive || location.kind !== 'surface') return undefined;
    const parsed = location.path
      ? parseTablePathname(location.path)
      : undefined;
    const rawBasis = location.query?.basis?.trim().toLowerCase();
    const basis = rawBasis && isDesignBasisId(rawBasis) ? rawBasis : undefined;
    return {
      seriesId: parsed?.series ?? DEFAULT_TABLE_SERIES,
      mode: parsed?.mode ?? DEFAULT_TABLE_MODE,
      basis,
    };
  }, [isTablesActive, location]);

  const navigateHref = useCallback(
    (targetHref: string, options?: { readonly replace?: boolean }) => {
      const parts = parseHrefToUrlParts(targetHref);
      const upgraded = libraryRouterCodec.upgradeLegacy?.(parts);
      const nextLocation = libraryRouterCodec.parse(
        upgraded ? parseHrefToUrlParts(upgraded) : parts,
      );
      if (nextLocation.kind === 'report') {
        const hasNonReservedInputs = Boolean(
          nextLocation.inputs &&
            Object.keys(nextLocation.inputs).some(
              (key) => !RESERVED_REPORT_QUERY_SET.has(key),
            ),
        );
        if (!hasNonReservedInputs) {
          setLastTableReturn(undefined);
        }
      }
      router.navigate(nextLocation, options);
      if (
        typeof window !== 'undefined' &&
        nextLocation.kind === 'surface' &&
        (nextLocation.surfaceId === 'changes-index' ||
          nextLocation.surfaceId === 'calc-changes')
      ) {
        window.scrollTo({ top: 0 });
      }
    },
    [router],
  );

  const handleTableDrilldown = useCallback(
    (payload: SeriesTableDrilldownPayload) => {
      const nextLocation = libraryRouterCodec.parse(
        parseHrefToUrlParts(payload.href),
      );
      const drilldownHadNonReservedInputs = Boolean(
        nextLocation.kind === 'report' &&
          nextLocation.inputs &&
          Object.keys(nextLocation.inputs).some(
            (key) => !RESERVED_REPORT_QUERY_SET.has(key),
          ),
      );
      const drilldownBasis =
        nextLocation.kind === 'report' ? nextLocation.inputs?.basis : undefined;
      setLastTableReturn({
        reportId: payload.reportId,
        seriesId: payload.seriesId,
        seriesShortLabel: payload.seriesShortLabel,
        mode: payload.mode,
        href: payload.tableHref,
        drilldownHadNonReservedInputs,
        drilldownBasis,
      });
      router.navigate(nextLocation, { replace: false });
    },
    [router],
  );

  const handleTableRouteChange = useCallback(
    (
      next: {
        readonly seriesId: SectionSeriesId;
        readonly mode: TableModeId;
        readonly basis: 'cen' | 'uk' | 'de';
      },
      options?: { readonly replace?: boolean },
    ) => {
      router.navigate(
        {
          kind: 'surface',
          surfaceId: 'tables',
          path: buildCanonicalTablePath(next.seriesId, next.mode),
          query: { basis: next.basis },
        },
        options,
      );
    },
    [router],
  );

  const tablesState = useSeriesTablesState({
    active: isTablesActive,
    routeTarget: activeTableRouteTarget,
    onRouteChange: handleTableRouteChange,
    onDrilldown: handleTableDrilldown,
  });

  useEffect(() => {
    if (location.kind !== 'report' || !lastTableReturn) return;
    if (location.reportId !== lastTableReturn.reportId) {
      setLastTableReturn(undefined);
      return;
    }
    const hasNonReservedInputs = Boolean(
      location.inputs &&
        Object.keys(location.inputs).some(
          (key) => !RESERVED_REPORT_QUERY_SET.has(key),
        ),
    );
    if (
      lastTableReturn.drilldownHadNonReservedInputs &&
      !hasNonReservedInputs
    ) {
      setLastTableReturn(undefined);
      return;
    }
    if (
      !lastTableReturn.drilldownHadNonReservedInputs &&
      location.inputs?.basis !== lastTableReturn.drilldownBasis
    ) {
      setLastTableReturn(undefined);
    }
  }, [lastTableReturn, location]);

  const handleSelectSurface = useCallback(
    (surfaceId: string | undefined) => {
      if (surfaceId === 'tables') {
        const nextLocation = libraryRouterCodec.parse(
          parseHrefToUrlParts(tablesState.currentTableHref),
        );
        router.navigate(nextLocation, { replace: false });
        return;
      }
      router.navigate(lastReportLocationRef.current ?? { kind: 'report' }, {
        replace: false,
      });
    },
    [router, tablesState.currentTableHref],
  );

  const activeReportBasis = useMemo(() => {
    if (location.kind !== 'report') return undefined;
    const raw = location.inputs?.basis?.trim().toLowerCase();
    return raw && isDesignBasisId(raw) ? raw : undefined;
  }, [location]);

  const workspaceSurfaces = useMemo<readonly WorkspaceCustomSurface[]>(
    () => [
      {
        id: 'tables',
        label: 'Series Tables',
        shortLabel: 'Tables',
        railCode: '⊞',
        code: 'EN 1993',
        href: tablesState.currentTableHref,
        parentDisciplineId: 'steel',
        count: tablesState.seriesList.length || TOTAL_SECTION_SERIES_COUNT,
        breadcrumb: 'Steel / Series Tables',
        title: tablesState.activeSeries?.name ?? 'Series Tables',
        headerActions: <SeriesTablesHeaderActions state={tablesState} />,
        renderSidebar: (ctx) => (
          <SeriesTablesSidebar
            state={tablesState}
            searchInputRef={ctx?.searchInputRef}
            onAfterSelect={ctx?.closeMobileNav}
          />
        ),
        renderMain: () => <SeriesTablesWorkspaceView state={tablesState} />,
      },
    ],
    [tablesState],
  );

  return (
    <>
      {isChangesIndex ? (
        <ChangesIndexPage onNavigate={navigateHref} />
      ) : calcChangesReportId ? (
        <CalcChangesPage
          reportId={calcChangesReportId}
          onNavigate={navigateHref}
        />
      ) : (
        <CalculationApp
          brand="CSO Library"
          router={router}
          reservedQueryParams={RESERVED_REPORT_QUERY_PARAMS}
          catalog={eurocodeCatalog}
          surfaces={workspaceSurfaces}
          activeSurfaceId={isTablesActive ? 'tables' : undefined}
          onSelectSurface={handleSelectSurface}
          liveReload={false}
          preferDefaultRun={Boolean(
            (import.meta as { readonly env?: { readonly PROD?: boolean } }).env
              ?.PROD,
          )}
          preferCacheableGet={true}
          onSelectReport={() => {
            setLastTableReturn(undefined);
          }}
          checksActions={(report) => {
            if (!report && !lastTableReturn) return null;
            const changesHref = report
              ? (LIBRARY_ROUTE_INDEX.changesPathById.get(report.id) ??
                `/calc/${encodeURIComponent(report.id)}/changes`)
              : undefined;
            return (
              <div className="flex flex-wrap items-center gap-2">
                {lastTableReturn && (
                  <a
                    href={lastTableReturn.href}
                    data-slot="back-to-table-link"
                    onClick={(event) => {
                      if (isPlainLeftClick(event)) {
                        event.preventDefault();
                        const targetHref = lastTableReturn.href;
                        setLastTableReturn(undefined);
                        navigateHref(targetHref);
                      }
                    }}
                    className="inline-flex h-7 items-center rounded-none border border-primary/40 bg-primary/10 px-2.5 text-xs font-medium text-primary transition-colors hover:bg-primary/15"
                  >
                    ← Back to {lastTableReturn.seriesShortLabel} Table
                  </a>
                )}
                {changesHref && (
                  <a
                    href={changesHref}
                    onClick={(event) => {
                      if (isPlainLeftClick(event)) {
                        event.preventDefault();
                        navigateHref(changesHref);
                      }
                    }}
                    className="inline-flex h-7 items-center rounded-none border border-border bg-background px-2.5 text-xs font-medium text-foreground transition-colors hover:bg-muted"
                  >
                    See Changes
                  </a>
                )}
              </div>
            );
          }}
          renderInputToolbar={(context) => (
            <SectionPresetPicker
              context={context}
              activeBasis={activeReportBasis}
              onOpenTables={navigateHref}
            />
          )}
        />
      )}
      <Analytics />
    </>
  );
}

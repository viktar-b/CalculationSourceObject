import {
  CalculationApp,
  type CalculationAppReportRequest,
  readReportIdFromHash,
  type WorkspaceCustomSurface,
} from '@cs-object/react/workspace';
import { Analytics } from '@vercel/analytics/react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { SectionSeriesId } from './catalog/api.ts';
import { SectionPresetPicker } from './catalog/SectionPresetPicker.tsx';
import { CalcChangesPage } from './history/CalcChangesPage.tsx';
import { ChangesIndexPage } from './history/ChangesIndexPage.tsx';
import { eurocodeCatalog } from './lib/eurocode-catalog.tsx';
import { readInputOverridesFromLocation } from './tables/batch-engine.ts';
import {
  parseTableQueryFromSearch,
  type SeriesTableDrilldownPayload,
  SeriesTablesHeaderActions,
  SeriesTablesSidebar,
  SeriesTablesWorkspaceView,
  TOTAL_SECTION_SERIES_COUNT,
  useSeriesTablesState,
} from './tables/SeriesTablesPage.tsx';
import type { TableModeId } from './tables/table-config.ts';

type Route =
  | { readonly kind: 'workspace'; readonly initialReportId?: string }
  | { readonly kind: 'tables' }
  | { readonly kind: 'changes-index' }
  | { readonly kind: 'calc-changes'; readonly reportId: string };

interface TableReturnContext {
  readonly seriesId: SectionSeriesId;
  readonly seriesShortLabel: string;
  readonly mode: TableModeId;
  readonly href: string;
}

function decodePart(raw: string): string {
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

function parseRoute(pathname: string): Route {
  const trimmed =
    pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname || '/';
  if (trimmed === '/tables') {
    return { kind: 'tables' };
  }
  if (trimmed === '/changes') {
    return { kind: 'changes-index' };
  }
  const calcChanges = /^\/calc\/([^/]+)\/changes$/.exec(trimmed);
  if (calcChanges?.[1]) {
    return { kind: 'calc-changes', reportId: decodePart(calcChanges[1]) };
  }
  const calcView = /^\/calc\/([^/]+)$/.exec(trimmed);
  if (calcView?.[1]) {
    return { kind: 'workspace', initialReportId: decodePart(calcView[1]) };
  }
  return { kind: 'workspace' };
}

function readCurrentRoute(): Route {
  if (typeof window === 'undefined') return { kind: 'workspace' };
  return parseRoute(window.location.pathname);
}

function readInitialWorkspaceUrl(): string {
  if (typeof window === 'undefined') return '/';
  const parsed = parseRoute(window.location.pathname);
  if (parsed.kind === 'workspace') {
    return `${window.location.pathname}${window.location.search}${window.location.hash}`;
  }
  return '/';
}

function readInitialWorkspaceInputs():
  | Readonly<Record<string, number>>
  | undefined {
  if (typeof window === 'undefined') return undefined;
  if (parseRoute(window.location.pathname).kind !== 'workspace') {
    return undefined;
  }
  const overrides = readInputOverridesFromLocation(
    window.location.search,
    window.location.hash,
  );
  return Object.keys(overrides).length > 0 ? overrides : undefined;
}

export default function App() {
  const [route, setRoute] = useState<Route>(readCurrentRoute);
  const [initialInputs, setInitialInputs] = useState<
    Readonly<Record<string, number>> | undefined
  >(readInitialWorkspaceInputs);
  const [reportRequest, setReportRequest] =
    useState<CalculationAppReportRequest>();
  const [lastTableReturn, setLastTableReturn] = useState<TableReturnContext>();
  const requestNonceRef = useRef(0);
  const lastWorkspaceUrlRef = useRef(readInitialWorkspaceUrl());

  const initialTableQuery = useMemo(() => {
    if (typeof window === 'undefined') return undefined;
    if (parseRoute(window.location.pathname).kind !== 'tables') {
      return undefined;
    }
    return parseTableQueryFromSearch(window.location.search);
  }, []);

  const handleTableDrilldown = useCallback(
    (payload: SeriesTableDrilldownPayload) => {
      setLastTableReturn({
        seriesId: payload.seriesId,
        seriesShortLabel: payload.seriesShortLabel,
        mode: payload.mode,
        href: payload.tableHref,
      });
      setInitialInputs(undefined);
      lastWorkspaceUrlRef.current = payload.href;
      if (typeof window !== 'undefined') {
        window.history.pushState(null, '', payload.href);
      }
      requestNonceRef.current += 1;
      setReportRequest({
        reportId: payload.reportId,
        inputs: payload.inputs,
        nonce: requestNonceRef.current,
      });
      setRoute({ kind: 'workspace' });
    },
    [],
  );

  const tablesState = useSeriesTablesState({
    active: route.kind === 'tables',
    initialQuery: initialTableQuery,
    onDrilldown: handleTableDrilldown,
  });

  const navigate = useCallback(
    (target: string) => {
      if (typeof window === 'undefined') return;
      const resolved = new URL(target, window.location.origin);
      const nextRoute = parseRoute(resolved.pathname);
      if (nextRoute.kind === 'tables') {
        tablesState.applyTableQuery(parseTableQueryFromSearch(resolved.search));
      } else if (nextRoute.kind === 'workspace') {
        setReportRequest(undefined);
        setInitialInputs(undefined);
        setLastTableReturn(undefined);
        lastWorkspaceUrlRef.current = `${resolved.pathname}${resolved.search}${resolved.hash}`;
      } else {
        setReportRequest(undefined);
        setInitialInputs(undefined);
      }
      window.history.pushState(
        null,
        '',
        `${resolved.pathname}${resolved.search}${resolved.hash}`,
      );
      setRoute(nextRoute);
      window.scrollTo({ top: 0 });
    },
    [tablesState.applyTableQuery],
  );

  const handleSelectSurface = useCallback(
    (surfaceId: string | undefined) => {
      if (surfaceId === 'tables') {
        const targetHref = tablesState.currentTableHref;
        if (typeof window !== 'undefined') {
          window.history.pushState(null, '', targetHref);
        }
        setRoute({ kind: 'tables' });
        return;
      }
      if (typeof window !== 'undefined') {
        window.history.pushState(null, '', lastWorkspaceUrlRef.current || '/');
      }
      setRoute({ kind: 'workspace' });
    },
    [tablesState.currentTableHref],
  );

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onPopState = () => {
      const nextRoute = readCurrentRoute();
      if (nextRoute.kind === 'tables') {
        tablesState.applyTableQuery(
          parseTableQueryFromSearch(window.location.search),
        );
      } else if (nextRoute.kind === 'workspace') {
        lastWorkspaceUrlRef.current = `${window.location.pathname}${window.location.search}${window.location.hash}`;
        const overrides = readInputOverridesFromLocation(
          window.location.search,
          window.location.hash,
        );
        const hasOverrides = Object.keys(overrides).length > 0;
        if (!hasOverrides) {
          setLastTableReturn(undefined);
        }
        const targetId =
          nextRoute.initialReportId ??
          readReportIdFromHash(window.location.hash);
        if (targetId) {
          requestNonceRef.current += 1;
          setReportRequest({
            reportId: targetId,
            inputs: hasOverrides ? overrides : undefined,
            nonce: requestNonceRef.current,
          });
        } else {
          setReportRequest(undefined);
        }
        setInitialInputs(undefined);
      } else {
        setReportRequest(undefined);
        setInitialInputs(undefined);
      }
      setRoute(nextRoute);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [tablesState.applyTableQuery]);

  const workspaceSurfaces = useMemo<readonly WorkspaceCustomSurface[]>(
    () => [
      {
        id: 'tables',
        label: 'Series Tables',
        shortLabel: 'Tables',
        railCode: '⊞',
        code: 'EN 1993',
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

  const isHistoryRoute =
    route.kind === 'changes-index' || route.kind === 'calc-changes';

  return (
    <>
      {route.kind === 'changes-index' ? (
        <ChangesIndexPage onNavigate={navigate} />
      ) : route.kind === 'calc-changes' ? (
        <CalcChangesPage reportId={route.reportId} onNavigate={navigate} />
      ) : (
        <CalculationApp
          brand="CSO Library"
          catalog={eurocodeCatalog}
          surfaces={workspaceSurfaces}
          activeSurfaceId={route.kind === 'tables' ? 'tables' : undefined}
          onSelectSurface={handleSelectSurface}
          reportRequest={reportRequest}
          liveReload={false}
          preferDefaultRun={import.meta.env.PROD}
          initialReportId={
            !isHistoryRoute && route.kind === 'workspace'
              ? route.initialReportId
              : undefined
          }
          initialInputs={
            !isHistoryRoute && route.kind === 'workspace'
              ? initialInputs
              : undefined
          }
          onSelectReport={(report) => {
            setReportRequest(undefined);
            setInitialInputs(undefined);
            setLastTableReturn(undefined);
            const href = `/#${encodeURIComponent(report.id)}`;
            lastWorkspaceUrlRef.current = href;
            if (typeof window === 'undefined') return;
            window.history.replaceState(null, '', href);
          }}
          checksActions={(report) => {
            if (!report && !lastTableReturn) return null;
            const changesHref = report
              ? `/calc/${encodeURIComponent(report.id)}/changes`
              : undefined;
            return (
              <div className="flex flex-wrap items-center gap-2">
                {lastTableReturn && (
                  <a
                    href={lastTableReturn.href}
                    data-slot="back-to-table-link"
                    onClick={(event) => {
                      if (
                        event.defaultPrevented ||
                        event.button !== 0 ||
                        event.metaKey ||
                        event.ctrlKey ||
                        event.shiftKey ||
                        event.altKey
                      ) {
                        return;
                      }
                      event.preventDefault();
                      navigate(lastTableReturn.href);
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
                      if (
                        event.defaultPrevented ||
                        event.button !== 0 ||
                        event.metaKey ||
                        event.ctrlKey ||
                        event.shiftKey ||
                        event.altKey
                      ) {
                        return;
                      }
                      event.preventDefault();
                      navigate(changesHref);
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
            <SectionPresetPicker context={context} onOpenTables={navigate} />
          )}
        />
      )}
      <Analytics />
    </>
  );
}

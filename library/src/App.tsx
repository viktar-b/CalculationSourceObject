import { CalculationApp } from '@cs-object/react/workspace';
import { Analytics } from '@vercel/analytics/react';
import { useCallback, useEffect, useState } from 'react';
import { SectionPresetPicker } from './catalog/SectionPresetPicker.tsx';
import { CalcChangesPage } from './history/CalcChangesPage.tsx';
import { ChangesIndexPage } from './history/ChangesIndexPage.tsx';
import { eurocodeCatalog } from './lib/eurocode-catalog.tsx';
import { SeriesTablesPage } from './tables/SeriesTablesPage.tsx';

type Route =
  | { readonly kind: 'workspace'; readonly initialReportId?: string }
  | { readonly kind: 'tables' }
  | { readonly kind: 'changes-index' }
  | { readonly kind: 'calc-changes'; readonly reportId: string };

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

export default function App() {
  const [route, setRoute] = useState<Route>(readCurrentRoute);

  const navigate = useCallback((target: string) => {
    if (typeof window === 'undefined') return;
    const resolved = new URL(target, window.location.origin);
    window.history.pushState(
      null,
      '',
      `${resolved.pathname}${resolved.search}${resolved.hash}`,
    );
    setRoute(parseRoute(resolved.pathname));
    window.scrollTo({ top: 0 });
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onPopState = () => {
      setRoute(readCurrentRoute());
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  return (
    <>
      {route.kind === 'tables' ? (
        <SeriesTablesPage onNavigate={navigate} />
      ) : route.kind === 'changes-index' ? (
        <ChangesIndexPage onNavigate={navigate} />
      ) : route.kind === 'calc-changes' ? (
        <CalcChangesPage reportId={route.reportId} onNavigate={navigate} />
      ) : (
        <CalculationApp
          brand="CSO Library"
          catalog={eurocodeCatalog}
          liveReload={false}
          preferDefaultRun
          initialReportId={route.initialReportId}
          onSelectReport={(report) => {
            if (typeof window === 'undefined') return;
            window.history.replaceState(
              null,
              '',
              `/#${encodeURIComponent(report.id)}`,
            );
          }}
          headerActions={
            <a
              href="/tables"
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
                navigate('/tables');
              }}
              className="inline-flex h-8 shrink-0 items-center justify-center border border-transparent px-2.5 text-xs font-medium whitespace-nowrap text-foreground transition-colors hover:bg-muted focus-visible:border-ring focus-visible:ring-1 focus-visible:ring-ring/50"
            >
              Series Tables
            </a>
          }
          checksActions={(report) => {
            if (!report) return null;
            const href = `/calc/${encodeURIComponent(report.id)}/changes`;
            return (
              <a
                href={href}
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
                  navigate(href);
                }}
                className="inline-flex h-7 items-center rounded-none border border-border bg-background px-2.5 text-xs font-medium text-foreground transition-colors hover:bg-muted"
              >
                See Changes
              </a>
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

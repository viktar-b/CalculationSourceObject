import { CalculationApp } from '@cs-object/react/workspace';
import { Analytics } from '@vercel/analytics/react';
import { useCallback, useEffect, useState } from 'react';
import { CalcChangesPage } from './history/CalcChangesPage.tsx';
import { ChangesIndexPage } from './history/ChangesIndexPage.tsx';

type Route =
  | { readonly kind: 'workspace'; readonly initialReportId?: string }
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

function readHashReportId(): string | undefined {
  const raw = window.location.hash.replace(/^#/, '').trim();
  return raw ? decodePart(raw) : undefined;
}

function readInitialRoute(): Route {
  const parsed = parseRoute(window.location.pathname);
  if (parsed.kind === 'workspace' && parsed.initialReportId) {
    const targetHash = `#${encodeURIComponent(parsed.initialReportId)}`;
    if (window.location.hash !== targetHash) {
      window.history.replaceState(null, '', `/${targetHash}`);
    }
    return { kind: 'workspace' };
  }
  return parsed;
}

export default function App() {
  const [route, setRoute] = useState<Route>(readInitialRoute);

  const navigate = useCallback((target: string) => {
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
    const onPopState = () => {
      setRoute(parseRoute(window.location.pathname));
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const openCurrentChanges = useCallback(() => {
    const activeId = readHashReportId();
    if (activeId) {
      navigate(`/calc/${encodeURIComponent(activeId)}/changes`);
    } else {
      navigate('/changes');
    }
  }, [navigate]);

  return (
    <>
      {route.kind === 'changes-index' ? (
        <ChangesIndexPage onNavigate={navigate} />
      ) : route.kind === 'calc-changes' ? (
        <CalcChangesPage reportId={route.reportId} onNavigate={navigate} />
      ) : (
        <CalculationApp
          brand="CSO Library"
          liveReload={false}
          preferDefaultRun
          headerActions={
            <button
              type="button"
              onClick={openCurrentChanges}
              className="inline-flex h-8 items-center rounded-md px-2.5 font-sans text-xs font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            >
              Changes
            </button>
          }
        />
      )}
      <Analytics />
    </>
  );
}

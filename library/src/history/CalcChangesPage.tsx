import { useCallback, useEffect, useState } from 'react';
import { DiffViewer } from './DiffViewer.tsx';
import {
  type CalcHistoryPayload,
  type DiffViewMode,
  formatShortDate,
  githubBlobUrl,
  githubCommitUrl,
  githubCommitsUrl,
  githubPrUrl,
  PRODUCTION_ORIGIN,
} from './types.ts';

interface CalcChangesPageProps {
  readonly reportId: string;
  readonly onNavigate: (path: string) => void;
}

interface SheetComparisonState {
  readonly loading: boolean;
  readonly error?: string;
  readonly prodHtmlUrl?: string;
  readonly currentHtmlUrl?: string;
}

async function fetchDefaultReportHtmlUrl(
  origin: string,
  reportId: string,
  apiPrefix: '/api' | '/api/v1',
): Promise<string> {
  const base = `${origin.replace(/\/+$/, '')}${apiPrefix}/reports/${encodeURIComponent(reportId)}`;
  const defaultRes = await fetch(`${base}/default-run`);
  if (defaultRes.ok) {
    const payload = (await defaultRes.json()) as { readonly html?: string };
    if (payload.html) {
      return new URL(payload.html, origin).toString();
    }
  }
  // Fallback for local cso dev server: fetch definition defaults and POST /runs.
  const defRes = await fetch(`${base}/definition`);
  if (!defRes.ok) {
    throw new Error(`Could not load definition (${defRes.status})`);
  }
  const def = (await defRes.json()) as {
    readonly inputs?: ReadonlyArray<{
      readonly name: string;
      readonly defaultValue?: number;
    }>;
  };
  const inputs: Record<string, number> = {};
  for (const inp of def.inputs ?? []) {
    if (typeof inp.defaultValue === 'number') {
      inputs[inp.name] = inp.defaultValue;
    }
  }
  const runRes = await fetch(`${base}/runs`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ inputs }),
  });
  if (!runRes.ok) {
    throw new Error(`Could not run calculation (${runRes.status})`);
  }
  const run = (await runRes.json()) as { readonly html?: string };
  if (!run.html) {
    throw new Error('Calculation run returned no report HTML URL');
  }
  return new URL(run.html, origin).toString();
}

export function CalcChangesPage({
  reportId,
  onNavigate,
}: CalcChangesPageProps) {
  const [history, setHistory] = useState<CalcHistoryPayload>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string>();
  const [mode, setMode] = useState<DiffViewMode>('unified');
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());
  const [showRenderedCompare, setShowRenderedCompare] = useState(false);
  const [compareState, setCompareState] = useState<SheetComparisonState>({
    loading: false,
  });

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(undefined);
    setShowRenderedCompare(false);
    setCompareState({ loading: false });

    fetch(`/history/${encodeURIComponent(reportId)}.json`)
      .then(async (res) => {
        if (!res.ok) {
          throw new Error(
            res.status === 404
              ? `No git history found for calculation "${reportId}".`
              : `Failed to load history (${res.status})`,
          );
        }
        return (await res.json()) as CalcHistoryPayload;
      })
      .then((payload) => {
        if (!active) return;
        setHistory(payload);
        const initialOpen = new Set<string>();
        if (payload.commits[0]) {
          initialOpen.add(payload.commits[0].sha);
        }
        setExpanded(initialOpen);
        setLoading(false);
      })
      .catch((err: unknown) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : String(err));
        setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [reportId]);

  const toggleCommit = useCallback((sha: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(sha)) next.delete(sha);
      else next.add(sha);
      return next;
    });
  }, []);

  const expandAll = useCallback(() => {
    if (!history) return;
    setExpanded(new Set(history.commits.map((commit) => commit.sha)));
  }, [history]);

  const collapseAll = useCallback(() => {
    setExpanded(new Set());
  }, []);

  const handleToggleRenderedCompare = useCallback(() => {
    setShowRenderedCompare((prev) => {
      const next = !prev;
      if (next && !compareState.currentHtmlUrl && !compareState.loading) {
        setCompareState({ loading: true });
        const currentOrigin = window.location.origin;
        const isProdOrigin = currentOrigin === PRODUCTION_ORIGIN;
        Promise.all([
          fetchDefaultReportHtmlUrl(
            PRODUCTION_ORIGIN,
            reportId,
            '/api/v1',
          ).catch(() => undefined),
          isProdOrigin
            ? Promise.resolve(undefined)
            : fetchDefaultReportHtmlUrl(currentOrigin, reportId, '/api'),
        ])
          .then(([prodHtmlUrl, currentHtmlUrl]) => {
            setCompareState({
              loading: false,
              prodHtmlUrl,
              currentHtmlUrl: currentHtmlUrl ?? prodHtmlUrl,
              ...(isProdOrigin
                ? {
                    error:
                      'You are viewing production; open this page on localhost or a PR preview to compare against production.',
                  }
                : !prodHtmlUrl
                  ? {
                      error:
                        'Could not reach production (new calculation or offline); showing current rendered sheet only.',
                    }
                  : {}),
            });
          })
          .catch((err: unknown) => {
            setCompareState({
              loading: false,
              error: err instanceof Error ? err.message : String(err),
            });
          });
      }
      return next;
    });
  }, [compareState.currentHtmlUrl, compareState.loading, reportId]);

  const allExpanded = Boolean(
    history &&
      history.commits.length > 0 &&
      expanded.size === history.commits.length,
  );

  return (
    <div className="min-h-screen bg-background text-foreground">
      <header className="sticky top-0 z-20 border-b border-border bg-background/95 backdrop-blur">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex min-w-0 items-center gap-2 text-sm">
            <button
              type="button"
              onClick={() => onNavigate('/')}
              className="font-sans font-semibold tracking-tight text-foreground hover:opacity-80"
            >
              CSO Library
            </button>
            <span className="text-muted-foreground">/</span>
            <button
              type="button"
              onClick={() => onNavigate('/changes')}
              className="text-muted-foreground hover:text-foreground"
            >
              Changes
            </button>
            <span className="text-muted-foreground">/</span>
            <span className="truncate font-mono text-xs text-foreground">
              {reportId}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <button
              type="button"
              onClick={() => onNavigate(`/#${encodeURIComponent(reportId)}`)}
              className="rounded-md border border-border bg-card px-2.5 py-1.5 font-sans font-medium text-foreground transition-colors hover:bg-muted"
            >
              Open calculator
            </button>
            {history ? (
              <a
                href={githubCommitsUrl(history.source)}
                target="_blank"
                rel="noreferrer"
                className="rounded-md border border-border bg-card px-2.5 py-1.5 font-sans font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
              >
                GitHub history ↗
              </a>
            ) : null}
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 py-6 sm:px-6">
        {loading ? (
          <div className="rounded-md border border-border bg-card p-6 text-sm text-muted-foreground">
            Loading git history for <code className="font-mono">{reportId}</code>…
          </div>
        ) : error || !history ? (
          <div className="rounded-md border border-rose-500/30 bg-rose-500/10 p-6 text-sm">
            <p className="font-medium text-rose-700 dark:text-rose-300">
              {error ?? 'Unable to load calculation history.'}
            </p>
            <button
              type="button"
              onClick={() => onNavigate('/changes')}
              className="mt-3 rounded-md border border-border bg-card px-3 py-1.5 text-xs font-medium text-foreground hover:bg-muted"
            >
              Browse all calculation changes
            </button>
          </div>
        ) : (
          <div className="space-y-6">
            <section className="space-y-3 border-b border-border pb-5">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="space-y-1">
                  <div className="text-xs font-sans uppercase tracking-wider text-muted-foreground">
                    {history.group}
                  </div>
                  <h1 className="font-sans text-xl font-semibold tracking-tight sm:text-2xl">
                    {history.title}
                  </h1>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                    <a
                      href={githubBlobUrl(history.source)}
                      target="_blank"
                      rel="noreferrer"
                      className="font-mono hover:text-foreground hover:underline"
                    >
                      {history.source}
                    </a>
                    <span>·</span>
                    <span>
                      {history.commits.length}{' '}
                      {history.commits.length === 1 ? 'commit' : 'commits'}
                    </span>
                    {history.branchName ? (
                      <>
                        <span>·</span>
                        <span className="font-mono">
                          {history.branchName}@{history.headShortSha}
                        </span>
                      </>
                    ) : null}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <fieldset
                    className="inline-flex overflow-hidden rounded-md border border-border bg-card"
                    aria-label="Diff layout"
                  >
                    <button
                      type="button"
                      onClick={() => setMode('unified')}
                      aria-pressed={mode === 'unified'}
                      className={`px-2.5 py-1.5 font-sans font-medium transition-colors ${
                        mode === 'unified'
                          ? 'bg-foreground text-background'
                          : 'text-muted-foreground hover:bg-muted hover:text-foreground'
                      }`}
                    >
                      Unified
                    </button>
                    <button
                      type="button"
                      onClick={() => setMode('split')}
                      aria-pressed={mode === 'split'}
                      className={`border-l border-border px-2.5 py-1.5 font-sans font-medium transition-colors ${
                        mode === 'split'
                          ? 'bg-foreground text-background'
                          : 'text-muted-foreground hover:bg-muted hover:text-foreground'
                      }`}
                    >
                      Split
                    </button>
                  </fieldset>

                  <button
                    type="button"
                    onClick={allExpanded ? collapseAll : expandAll}
                    className="rounded-md border border-border bg-card px-2.5 py-1.5 font-sans font-medium text-muted-foreground hover:bg-muted hover:text-foreground"
                  >
                    {allExpanded ? 'Collapse all' : 'Expand all'}
                  </button>

                  <button
                    type="button"
                    onClick={handleToggleRenderedCompare}
                    aria-pressed={showRenderedCompare}
                    className={`rounded-md border px-2.5 py-1.5 font-sans font-medium transition-colors ${
                      showRenderedCompare
                        ? 'border-foreground bg-foreground text-background'
                        : 'border-border bg-card text-foreground hover:bg-muted'
                    }`}
                  >
                    {showRenderedCompare
                      ? 'Hide rendered sheet compare'
                      : 'Compare rendered sheet vs prod'}
                  </button>
                </div>
              </div>

              {history.trackedFiles.length > 1 ? (
                <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground">
                  <span className="font-sans">Tracked files:</span>
                  {history.trackedFiles.map((filePath) => (
                    <code
                      key={filePath}
                      className="rounded border border-border/70 bg-muted/40 px-1.5 py-0.5 font-mono text-[11px]"
                    >
                      {filePath.split('/').slice(-2).join('/')}
                    </code>
                  ))}
                </div>
              ) : null}

              {history.shallow ? (
                <div className="rounded-md border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-300">
                  Built from a shallow git clone. Enable{' '}
                  <code className="font-mono">VERCEL_DEEP_CLONE=1</code> in
                  Vercel project settings to include full commit history.
                </div>
              ) : null}
            </section>

            {showRenderedCompare ? (
              <section className="space-y-3 rounded-lg border border-border bg-card p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="font-sans text-sm font-semibold">
                    Rendered sheet comparison (Production vs Current)
                  </h2>
                  {compareState.error ? (
                    <span className="text-xs text-amber-700 dark:text-amber-300">
                      {compareState.error}
                    </span>
                  ) : null}
                </div>
                {compareState.loading ? (
                  <p className="text-xs text-muted-foreground">
                    Running default inputs and loading rendered sheets…
                  </p>
                ) : (
                  <div className="grid gap-4 lg:grid-cols-2">
                    {compareState.prodHtmlUrl ? (
                      <div className="overflow-hidden rounded-md border border-border bg-white">
                        <div className="border-b border-border bg-muted/50 px-3 py-1.5 text-xs font-sans font-medium text-muted-foreground">
                          Production ({PRODUCTION_ORIGIN})
                        </div>
                        <iframe
                          title="Production rendered calculation sheet"
                          src={compareState.prodHtmlUrl}
                          sandbox="allow-same-origin"
                          className="h-[640px] w-full bg-white"
                        />
                      </div>
                    ) : null}
                    {compareState.currentHtmlUrl ? (
                      <div className="overflow-hidden rounded-md border border-border bg-white">
                        <div className="border-b border-border bg-muted/50 px-3 py-1.5 text-xs font-sans font-medium text-foreground">
                          Current ({history.branchName || 'local'}@
                          {history.headShortSha})
                        </div>
                        <iframe
                          title="Current rendered calculation sheet"
                          src={compareState.currentHtmlUrl}
                          sandbox="allow-same-origin"
                          className="h-[640px] w-full bg-white"
                        />
                      </div>
                    ) : null}
                  </div>
                )}
              </section>
            ) : null}

            {history.branchDiff ? (
              <section className="space-y-3 rounded-lg border-2 border-amber-500/40 bg-amber-500/5 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="rounded bg-amber-500/20 px-2 py-0.5 text-[11px] font-medium text-amber-800 dark:text-amber-200">
                      Unmerged / Branch diff
                    </span>
                    <span className="font-sans text-sm font-medium">
                      Changes vs <code className="font-mono">{history.branchDiff.baseRef}</code>
                    </span>
                  </div>
                  <span className="font-mono text-xs tabular-nums">
                    <span className="text-emerald-600 dark:text-emerald-400">
                      +{history.branchDiff.additions}
                    </span>{' '}
                    <span className="text-rose-600 dark:text-rose-400">
                      -{history.branchDiff.deletions}
                    </span>
                  </span>
                </div>
                <DiffViewer files={history.branchDiff.files} mode={mode} />
              </section>
            ) : null}

            <section className="space-y-3">
              <h2 className="font-sans text-sm font-semibold text-muted-foreground">
                Commit history
              </h2>
              {history.commits.length === 0 ? (
                <div className="rounded-md border border-border bg-card p-6 text-sm text-muted-foreground">
                  No commits recorded in the scanned git history window.
                </div>
              ) : (
                <div className="space-y-3">
                  {history.commits.map((commit, index) => {
                    const isOpen = expanded.has(commit.sha);
                    return (
                      <article
                        key={commit.sha}
                        className="overflow-hidden rounded-lg border border-border bg-card"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                          <button
                            type="button"
                            onClick={() => toggleCommit(commit.sha)}
                            aria-expanded={isOpen}
                            className="flex min-w-0 flex-1 items-start gap-2.5 text-left"
                          >
                            <span
                              className="mt-0.5 inline-block w-4 shrink-0 text-xs text-muted-foreground"
                              aria-hidden="true"
                            >
                              {isOpen ? '▾' : '▸'}
                            </span>
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="font-sans text-sm font-medium text-foreground">
                                  {commit.subject}
                                </span>
                                {index === 0 ? (
                                  <span className="rounded border border-border bg-muted px-1.5 py-0.5 text-[10px] font-medium uppercase text-muted-foreground">
                                    Latest
                                  </span>
                                ) : null}
                              </div>
                              <div className="mt-0.5 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-xs text-muted-foreground">
                                <span>{formatShortDate(commit.date)}</span>
                                <span>·</span>
                                <span>{commit.author}</span>
                                <span>·</span>
                                <span>
                                  {commit.files.length}{' '}
                                  {commit.files.length === 1 ? 'file' : 'files'}
                                </span>
                              </div>
                            </div>
                          </button>

                          <div className="flex shrink-0 items-center gap-3 text-xs">
                            <span className="font-mono tabular-nums">
                              <span className="text-emerald-600 dark:text-emerald-400">
                                +{commit.additions}
                              </span>{' '}
                              <span className="text-rose-600 dark:text-rose-400">
                                -{commit.deletions}
                              </span>
                            </span>
                            {commit.prNumber !== undefined ? (
                              <a
                                href={githubPrUrl(commit.prNumber)}
                                target="_blank"
                                rel="noreferrer"
                                className="rounded border border-border bg-muted/50 px-1.5 py-0.5 font-mono text-[11px] text-foreground hover:bg-muted"
                              >
                                #{commit.prNumber}
                              </a>
                            ) : null}
                            <a
                              href={githubCommitUrl(commit.sha)}
                              target="_blank"
                              rel="noreferrer"
                              className="rounded border border-border bg-muted/40 px-1.5 py-0.5 font-mono text-[11px] text-muted-foreground hover:bg-muted hover:text-foreground"
                              title={`Open commit ${commit.sha} on GitHub`}
                            >
                              {commit.shortSha} ↗
                            </a>
                          </div>
                        </div>

                        {isOpen ? (
                          <div className="border-t border-border bg-background/60 p-3">
                            <DiffViewer
                              files={commit.files}
                              mode={mode}
                              commitSha={commit.sha}
                            />
                          </div>
                        ) : null}
                      </article>
                    );
                  })}
                </div>
              )}
            </section>
          </div>
        )}
      </main>
    </div>
  );
}

import { useCallback, useEffect, useMemo, useState } from 'react';
import { FormulaDiffView } from './FormulaDiffView.tsx';
import {
  type CalcHistoryPayload,
  formatShortDate,
  githubCommitUrl,
  githubPrUrl,
} from './types.ts';

interface CalcChangesPageProps {
  readonly reportId: string;
  readonly onNavigate: (path: string) => void;
}

function summarizeChangeCounts(counts: {
  readonly addedCount: number;
  readonly modifiedCount: number;
  readonly removedCount: number;
}): string {
  const parts: string[] = [];
  if (counts.modifiedCount > 0) {
    parts.push(
      `${counts.modifiedCount} ${counts.modifiedCount === 1 ? 'formula' : 'formulas'} changed`,
    );
  }
  if (counts.addedCount > 0) {
    parts.push(`${counts.addedCount} added`);
  }
  if (counts.removedCount > 0) {
    parts.push(`${counts.removedCount} removed`);
  }
  return parts.join(' · ') || 'No formula changes';
}

export function CalcChangesPage({
  reportId,
  onNavigate,
}: CalcChangesPageProps) {
  const [history, setHistory] = useState<CalcHistoryPayload>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string>();
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());
  const [showNonFormula, setShowNonFormula] = useState(false);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(undefined);
    setShowNonFormula(false);

    fetch(`/history/${encodeURIComponent(reportId)}.json`)
      .then(async (res) => {
        if (!res.ok) {
          throw new Error(
            res.status === 404
              ? `No change history found for "${reportId}".`
              : `Failed to load history (${res.status})`,
          );
        }
        return (await res.json()) as CalcHistoryPayload;
      })
      .then((payload) => {
        if (!active) return;
        setHistory(payload);
        const initialOpen = new Set<string>();
        const firstRevision = payload.commits.find((c) => !c.isInitial);
        const defaultCommit = firstRevision ?? payload.commits[0];
        if (defaultCommit) {
          initialOpen.add(defaultCommit.sha);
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

  const formulaRevisions = useMemo(
    () => history?.commits.filter((c) => !c.isInitial) ?? [],
    [history],
  );
  const initialCommit = useMemo(
    () => history?.commits.find((c) => c.isInitial),
    [history],
  );

  return (
    <div className="min-h-screen bg-[#f8fafc] text-slate-900">
      <header className="sticky top-0 z-20 border-b border-slate-200 bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex min-w-0 items-center gap-2 font-sans text-sm">
            <button
              type="button"
              onClick={() => onNavigate('/')}
              className="font-semibold tracking-tight text-slate-900 hover:opacity-75"
            >
              CSO Library
            </button>
            <span className="text-slate-300">/</span>
            <button
              type="button"
              onClick={() => onNavigate('/changes')}
              className="text-slate-500 hover:text-slate-900"
            >
              Formula changes
            </button>
            <span className="text-slate-300">/</span>
            <span className="truncate font-medium text-slate-800">
              {history?.title ?? reportId}
            </span>
          </div>

          <button
            type="button"
            onClick={() => onNavigate(`/#${encodeURIComponent(reportId)}`)}
            className="rounded-md border border-slate-200 bg-white px-3 py-1.5 font-sans text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 hover:text-slate-900"
          >
            Open calculator
          </button>
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-4 py-7 sm:px-6">
        {loading ? (
          <div className="rounded-lg border border-slate-200 bg-white p-6 font-sans text-sm text-slate-500">
            Loading formula history…
          </div>
        ) : error || !history ? (
          <div className="rounded-lg border border-rose-200 bg-rose-50 p-6 font-sans text-sm text-rose-800">
            <p className="font-medium">
              {error ?? 'Unable to load formula history.'}
            </p>
            <button
              type="button"
              onClick={() => onNavigate('/changes')}
              className="mt-3 rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              Browse all calculation changes
            </button>
          </div>
        ) : (
          <div className="space-y-6">
            <section className="space-y-1.5 border-b border-slate-200 pb-5">
              <div className="font-sans text-xs font-medium uppercase tracking-wider text-slate-500">
                {history.group}
              </div>
              <h1 className="font-sans text-2xl font-semibold tracking-tight text-slate-900">
                {history.title}
              </h1>
              <p className="font-sans text-sm text-slate-600">
                {formulaRevisions.length === 0
                  ? 'No formula revisions since initial publication.'
                  : `${formulaRevisions.length} formula ${formulaRevisions.length === 1 ? 'revision' : 'revisions'} recorded — showing only changed, added, or removed equations.`}
              </p>
              {history.shallow ? (
                <div className="mt-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 font-sans text-xs text-amber-800">
                  Built from a shallow repository clone; full multi-commit
                  history requires <code className="font-mono">VERCEL_DEEP_CLONE=1</code>.
                </div>
              ) : null}
            </section>

            {history.branchDiff ? (
              <section className="space-y-3 rounded-xl border-2 border-amber-300 bg-amber-50/40 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2 font-sans">
                  <div className="flex items-center gap-2">
                    <span className="rounded-full bg-amber-200/80 px-2.5 py-0.5 text-[11px] font-semibold text-amber-950">
                      Pending changes
                    </span>
                    <span className="text-sm font-medium text-slate-900">
                      Formula changes compared to {history.branchDiff.baseRef}
                    </span>
                  </div>
                  <span className="text-xs font-medium text-slate-600">
                    {summarizeChangeCounts(history.branchDiff)}
                  </span>
                </div>
                <FormulaDiffView changes={history.branchDiff.changes} />
              </section>
            ) : null}

            {formulaRevisions.length > 0 ? (
              <section className="space-y-4">
                <h2 className="font-sans text-xs font-semibold uppercase tracking-wider text-slate-500">
                  Formula revisions
                </h2>
                {formulaRevisions.map((commit, index) => {
                  const isOpen = expanded.has(commit.sha);
                  return (
                    <article
                      key={commit.sha}
                      className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.03)]"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5">
                        <button
                          type="button"
                          onClick={() => toggleCommit(commit.sha)}
                          aria-expanded={isOpen}
                          className="flex min-w-0 flex-1 items-start gap-2.5 text-left"
                        >
                          <span
                            className="mt-0.5 inline-block w-4 shrink-0 text-xs text-slate-400"
                            aria-hidden="true"
                          >
                            {isOpen ? '▾' : '▸'}
                          </span>
                          <div className="min-w-0 flex-1 font-sans">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="text-sm font-semibold text-slate-900">
                                {commit.subject}
                              </span>
                              {index === 0 ? (
                                <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-medium text-slate-600">
                                  Latest
                                </span>
                              ) : null}
                            </div>
                            <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-slate-500">
                              <span>{formatShortDate(commit.date)}</span>
                              <span>·</span>
                              <span>{summarizeChangeCounts(commit)}</span>
                            </div>
                          </div>
                        </button>

                        <div className="flex shrink-0 items-center gap-2 font-sans text-xs">
                          {commit.prNumber !== undefined ? (
                            <a
                              href={githubPrUrl(commit.prNumber)}
                              target="_blank"
                              rel="noreferrer"
                              className="rounded border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
                            >
                              PR #{commit.prNumber}
                            </a>
                          ) : null}
                          <a
                            href={githubCommitUrl(commit.sha)}
                            target="_blank"
                            rel="noreferrer"
                            className="text-[11px] text-slate-400 hover:text-slate-700 hover:underline"
                          >
                            GitHub ↗
                          </a>
                        </div>
                      </div>

                      {isOpen ? (
                        <div className="border-t border-slate-200 bg-slate-50/60 p-4">
                          <FormulaDiffView changes={commit.changes} />
                        </div>
                      ) : null}
                    </article>
                  );
                })}
              </section>
            ) : null}

            {initialCommit ? (
              <section className="space-y-3">
                <h2 className="font-sans text-xs font-semibold uppercase tracking-wider text-slate-500">
                  Initial publication
                </h2>
                <article className="overflow-hidden rounded-xl border border-slate-200 bg-white">
                  <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                    <button
                      type="button"
                      onClick={() => toggleCommit(initialCommit.sha)}
                      aria-expanded={expanded.has(initialCommit.sha)}
                      className="flex min-w-0 flex-1 items-start gap-2.5 text-left font-sans"
                    >
                      <span
                        className="mt-0.5 inline-block w-4 shrink-0 text-xs text-slate-400"
                        aria-hidden="true"
                      >
                        {expanded.has(initialCommit.sha) ? '▾' : '▸'}
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="text-sm font-medium text-slate-800">
                          {initialCommit.subject}
                        </div>
                        <div className="mt-0.5 text-xs text-slate-500">
                          {formatShortDate(initialCommit.date)} ·{' '}
                          {initialCommit.addedCount} initial{' '}
                          {initialCommit.addedCount === 1
                            ? 'formula'
                            : 'formulas'}
                        </div>
                      </div>
                    </button>
                    <a
                      href={githubCommitUrl(initialCommit.sha)}
                      target="_blank"
                      rel="noreferrer"
                      className="font-sans text-[11px] text-slate-400 hover:text-slate-700 hover:underline"
                    >
                      GitHub ↗
                    </a>
                  </div>
                  {expanded.has(initialCommit.sha) ? (
                    <div className="border-t border-slate-200 bg-slate-50/60 p-4">
                      <FormulaDiffView changes={initialCommit.changes} />
                    </div>
                  ) : null}
                </article>
              </section>
            ) : null}

            {history.nonFormulaCommits.length > 0 ? (
              <section className="pt-2">
                <button
                  type="button"
                  onClick={() => setShowNonFormula((prev) => !prev)}
                  className="font-sans text-xs text-slate-500 hover:text-slate-800"
                >
                  {showNonFormula ? '▾' : '▸'}{' '}
                  {history.nonFormulaCommits.length} non-formula{' '}
                  {history.nonFormulaCommits.length === 1
                    ? 'update'
                    : 'updates'}{' '}
                  (documentation, formatting, or metadata only)
                </button>
                {showNonFormula ? (
                  <ul className="mt-2 divide-y divide-slate-200 rounded-lg border border-slate-200 bg-white font-sans text-xs">
                    {history.nonFormulaCommits.map((item) => (
                      <li
                        key={item.sha}
                        className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-slate-600"
                      >
                        <span>
                          <span className="mr-2 text-slate-400">
                            {formatShortDate(item.date)}
                          </span>
                          {item.subject}
                        </span>
                        <a
                          href={githubCommitUrl(item.sha)}
                          target="_blank"
                          rel="noreferrer"
                          className="text-[11px] text-slate-400 hover:text-slate-700 hover:underline"
                        >
                          GitHub ↗
                        </a>
                      </li>
                    ))}
                  </ul>
                ) : null}
              </section>
            ) : null}
          </div>
        )}
      </main>
    </div>
  );
}

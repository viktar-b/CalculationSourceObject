import { useEffect, useMemo, useState } from 'react';
import {
  formatShortDate,
  type HistoryIndexPayload,
  REPOSITORY_URL,
} from './types.ts';

interface ChangesIndexPageProps {
  readonly onNavigate: (path: string) => void;
}

export function ChangesIndexPage({ onNavigate }: ChangesIndexPageProps) {
  const [data, setData] = useState<HistoryIndexPayload>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string>();
  const [query, setQuery] = useState('');
  const [onlyBranchDiff, setOnlyBranchDiff] = useState(false);

  useEffect(() => {
    let active = true;
    fetch('/history/index.json')
      .then(async (res) => {
        if (!res.ok) {
          throw new Error(`Failed to load changes index (${res.status})`);
        }
        return (await res.json()) as HistoryIndexPayload;
      })
      .then((payload) => {
        if (!active) return;
        setData(payload);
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
  }, []);

  const branchDiffCount = useMemo(
    () => data?.reports.filter((item) => item.hasBranchDiff).length ?? 0,
    [data],
  );

  const filtered = useMemo(() => {
    if (!data) return [];
    const tokens = query
      .trim()
      .toLowerCase()
      .split(/\s+/)
      .filter(Boolean);
    return data.reports
      .filter((item) => {
        if (onlyBranchDiff && !item.hasBranchDiff) return false;
        if (tokens.length === 0) return true;
        const haystack = [
          item.id,
          item.title,
          item.group,
          item.source,
          item.latestCommit?.subject ?? '',
        ]
          .join(' ')
          .toLowerCase();
        return tokens.every((tok) => haystack.includes(tok));
      })
      .sort((a, b) => {
        if (a.hasBranchDiff !== b.hasBranchDiff) {
          return a.hasBranchDiff ? -1 : 1;
        }
        const dateA = a.latestCommit?.date ?? '';
        const dateB = b.latestCommit?.date ?? '';
        if (dateA !== dateB) return dateB.localeCompare(dateA);
        return a.title.localeCompare(b.title);
      });
  }, [data, onlyBranchDiff, query]);

  return (
    <div className="min-h-screen bg-background text-foreground">
      <header className="sticky top-0 z-20 border-b border-border bg-background/95 backdrop-blur">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-2 text-sm">
            <button
              type="button"
              onClick={() => onNavigate('/')}
              className="font-sans font-semibold tracking-tight text-foreground hover:opacity-80"
            >
              CSO Library
            </button>
            <span className="text-muted-foreground">/</span>
            <span className="font-sans font-medium text-foreground">
              Changes
            </span>
          </div>
          <div className="flex items-center gap-2 text-xs">
            <button
              type="button"
              onClick={() => onNavigate('/')}
              className="rounded-md border border-border bg-card px-2.5 py-1.5 font-sans font-medium text-foreground hover:bg-muted"
            >
              Back to library
            </button>
            <a
              href={`${REPOSITORY_URL}/commits/main/library/calculations`}
              target="_blank"
              rel="noreferrer"
              className="rounded-md border border-border bg-card px-2.5 py-1.5 font-sans font-medium text-muted-foreground hover:bg-muted hover:text-foreground"
            >
              GitHub log ↗
            </a>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 py-6 sm:px-6">
        <div className="mb-6 space-y-3">
          <div>
            <h1 className="font-sans text-xl font-semibold tracking-tight sm:text-2xl">
              Calculation Git Changes
            </h1>
            <p className="mt-1 font-sans text-sm text-muted-foreground">
              Inspect commit history and actual unified/split git diffs for
              every calculation in the library.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Filter by calculation, ID, file path, or commit message…"
              className="w-full max-w-md rounded-md border border-border bg-card px-3 py-1.5 text-xs text-foreground placeholder:text-muted-foreground focus:border-foreground focus:outline-none"
            />
            {branchDiffCount > 0 ? (
              <button
                type="button"
                onClick={() => setOnlyBranchDiff((prev) => !prev)}
                aria-pressed={onlyBranchDiff}
                className={`rounded-md border px-2.5 py-1.5 text-xs font-sans font-medium transition-colors ${
                  onlyBranchDiff
                    ? 'border-amber-600 bg-amber-500/20 text-amber-900 dark:text-amber-200'
                    : 'border-border bg-card text-muted-foreground hover:bg-muted hover:text-foreground'
                }`}
              >
                Branch changes ({branchDiffCount})
              </button>
            ) : null}
            {data ? (
              <span className="ml-auto font-mono text-xs text-muted-foreground">
                {filtered.length} / {data.reports.length} calculations ·{' '}
                {data.branchName}@{data.headShortSha}
              </span>
            ) : null}
          </div>
        </div>

        {loading ? (
          <div className="rounded-md border border-border bg-card p-6 text-sm text-muted-foreground">
            Loading calculation history index…
          </div>
        ) : error ? (
          <div className="rounded-md border border-rose-500/30 bg-rose-500/10 p-6 text-sm text-rose-700 dark:text-rose-300">
            {error}
          </div>
        ) : (
          <div className="overflow-hidden rounded-lg border border-border bg-card">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-border bg-muted/40 font-sans text-[11px] uppercase tracking-wider text-muted-foreground">
                  <th className="px-4 py-2.5">Calculation</th>
                  <th className="hidden px-4 py-2.5 md:table-cell">
                    Latest change
                  </th>
                  <th className="px-4 py-2.5 text-right">Commits</th>
                  <th className="hidden px-4 py-2.5 text-right sm:table-cell">
                    Updated
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {filtered.map((item) => (
                  <tr
                    key={item.id}
                    className="transition-colors hover:bg-muted/35"
                  >
                    <td className="px-4 py-3 align-top">
                      <button
                        type="button"
                        onClick={() =>
                          onNavigate(
                            `/calc/${encodeURIComponent(item.id)}/changes`,
                          )
                        }
                        className="group text-left"
                      >
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-sans text-sm font-medium text-foreground group-hover:underline">
                            {item.title}
                          </span>
                          {item.hasBranchDiff ? (
                            <span className="rounded bg-amber-500/20 px-1.5 py-0.5 font-mono text-[10px] text-amber-800 dark:text-amber-200">
                              +{item.branchAdditions ?? 0} -
                              {item.branchDeletions ?? 0}
                            </span>
                          ) : null}
                        </div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[11px] text-muted-foreground">
                          <span className="font-sans">{item.group}</span>
                          <span>·</span>
                          <span className="font-mono">{item.id}</span>
                        </div>
                      </button>
                    </td>
                    <td className="hidden max-w-md px-4 py-3 align-top md:table-cell">
                      {item.latestCommit ? (
                        <button
                          type="button"
                          onClick={() =>
                            onNavigate(
                              `/calc/${encodeURIComponent(item.id)}/changes`,
                            )
                          }
                          className="block truncate text-left font-sans text-muted-foreground hover:text-foreground"
                          title={item.latestCommit.subject}
                        >
                          <span className="mr-1.5 font-mono text-[11px] text-foreground/80">
                            {item.latestCommit.shortSha}
                          </span>
                          {item.latestCommit.subject}
                        </button>
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right align-top font-mono tabular-nums text-muted-foreground">
                      {item.commitCount}
                    </td>
                    <td className="hidden whitespace-nowrap px-4 py-3 text-right align-top text-muted-foreground sm:table-cell">
                      {item.latestCommit
                        ? formatShortDate(item.latestCommit.date)
                        : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </main>
    </div>
  );
}

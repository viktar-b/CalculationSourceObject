import { AsciiMathView } from '@cs-object/react';
import { useEffect, useMemo, useState } from 'react';
import {
  LIBRARY_REPORT_META_BY_ID,
  LIBRARY_ROUTE_INDEX,
} from '../lib/browser-route-index.ts';
import { formatReportScopePath } from '../lib/taxonomy.ts';
import {
  cleanCommitSubject,
  formatCategorySummary,
  formatShortDate,
  type HistoryIndexPayload,
} from './types.ts';

interface ChangesIndexPageProps {
  readonly onNavigate: (path: string) => void;
}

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

export function ChangesIndexPage({ onNavigate }: ChangesIndexPageProps) {
  const [data, setData] = useState<HistoryIndexPayload>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string>();
  const [query, setQuery] = useState('');
  const [onlyRevisions, setOnlyRevisions] = useState(true);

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
        const hasAnyRevision = payload.reports.some(
          (r) => r.revisionCount > 0 || r.hasBranchDiff,
        );
        setOnlyRevisions(hasAnyRevision);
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

  const revisedCount = useMemo(
    () =>
      data?.reports.filter(
        (item) => item.revisionCount > 0 || item.hasBranchDiff,
      ).length ?? 0,
    [data],
  );

  const filtered = useMemo(() => {
    if (!data) return [];
    const tokens = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return data.reports
      .filter((item) => {
        if (onlyRevisions && item.revisionCount === 0 && !item.hasBranchDiff) {
          return false;
        }
        if (tokens.length === 0) return true;
        const meta = LIBRARY_REPORT_META_BY_ID.get(item.id);
        const scopePath = formatReportScopePath({
          source: item.source,
          standards: meta?.standards,
          group: item.group,
        });
        const haystack = [
          item.id,
          item.title,
          item.shortTitle ?? '',
          item.group,
          scopePath,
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
        if (a.revisionCount > 0 !== b.revisionCount > 0) {
          return a.revisionCount > 0 ? -1 : 1;
        }
        const dateA = a.latestCommit?.date ?? '';
        const dateB = b.latestCommit?.date ?? '';
        if (dateA !== dateB) return dateB.localeCompare(dateA);
        return a.title.localeCompare(b.title);
      });
  }, [data, onlyRevisions, query]);

  return (
    <div className="min-h-screen bg-[#f8fafc] text-slate-900">
      <header className="sticky top-0 z-20 border-b border-slate-200 bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-2 font-sans text-sm">
            <a
              href="/"
              onClick={(event) => {
                if (isPlainLeftClick(event)) {
                  event.preventDefault();
                  onNavigate('/');
                }
              }}
              className="font-semibold tracking-tight text-slate-900 hover:opacity-75"
            >
              CSO Library
            </a>
            <span className="text-slate-300">/</span>
            <span className="font-medium text-slate-700">Changes</span>
          </div>
          <a
            href="/"
            onClick={(event) => {
              if (isPlainLeftClick(event)) {
                event.preventDefault();
                onNavigate('/');
              }
            }}
            className="rounded-md border border-slate-200 bg-white px-3 py-1.5 font-sans text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            Back to library
          </a>
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-4 py-7 sm:px-6">
        <div className="mb-6 space-y-3 font-sans">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
              Calculation Changes
            </h1>
            <p className="mt-1 text-sm text-slate-600">
              Review revisions to inputs, constants, formulas, notes, and checks
              — shown step by step in calculation sheet format.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search calculation or change summary…"
              className="w-full max-w-md rounded-md border border-slate-200 bg-white px-3 py-1.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-slate-400 focus:outline-none"
            />
            {revisedCount > 0 ? (
              <div className="inline-flex overflow-hidden rounded-md border border-slate-200 bg-white text-xs">
                <button
                  type="button"
                  onClick={() => setOnlyRevisions(true)}
                  aria-pressed={onlyRevisions}
                  className={`px-3 py-1.5 font-medium transition-colors ${
                    onlyRevisions
                      ? 'bg-slate-900 text-white'
                      : 'text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  Revised ({revisedCount})
                </button>
                <button
                  type="button"
                  onClick={() => setOnlyRevisions(false)}
                  aria-pressed={!onlyRevisions}
                  className={`border-l border-slate-200 px-3 py-1.5 font-medium transition-colors ${
                    !onlyRevisions
                      ? 'bg-slate-900 text-white'
                      : 'text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  All calculations ({data?.reports.length ?? 0})
                </button>
              </div>
            ) : null}
          </div>
        </div>

        {loading ? (
          <div className="rounded-lg border border-slate-200 bg-white p-6 font-sans text-sm text-slate-500">
            Loading calculation change history…
          </div>
        ) : error ? (
          <div className="rounded-lg border border-rose-200 bg-rose-50 p-6 font-sans text-sm text-rose-800">
            {error}
          </div>
        ) : (
          <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
            <table className="w-full border-collapse text-left font-sans text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-[11px] uppercase tracking-wider text-slate-500">
                  <th className="px-4 py-2.5">Calculation</th>
                  <th className="hidden px-4 py-2.5 md:table-cell">
                    Latest revision &amp; steps
                  </th>
                  <th className="px-4 py-2.5 text-right">Revisions</th>
                  <th className="hidden px-4 py-2.5 text-right sm:table-cell">
                    Updated
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {filtered.map((item) => {
                  const changesHref =
                    LIBRARY_ROUTE_INDEX.changesPathById.get(item.id) ??
                    `/calc/${encodeURIComponent(item.id)}/changes`;
                  return (
                    <tr
                      key={item.id}
                      className="transition-colors hover:bg-slate-50/80"
                    >
                      <td className="px-4 py-3 align-top">
                        <a
                          href={changesHref}
                          onClick={(event) => {
                            if (isPlainLeftClick(event)) {
                              event.preventDefault();
                              onNavigate(changesHref);
                            }
                          }}
                          className="group block text-left"
                        >
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-sm font-medium text-slate-900 group-hover:underline">
                              {item.title}
                            </span>
                            {item.hasBranchDiff ? (
                              <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-900">
                                {item.branchChangeCount ?? 0} pending
                              </span>
                            ) : null}
                          </div>
                          <div className="mt-0.5 text-[11px] text-slate-500">
                            {formatReportScopePath({
                              source: item.source,
                              standards: LIBRARY_REPORT_META_BY_ID.get(item.id)
                                ?.standards,
                              group: item.group,
                            })}
                          </div>
                        </a>
                      </td>
                      <td className="hidden max-w-md px-4 py-3 align-top md:table-cell">
                        {item.latestCommit ? (
                          <a
                            href={changesHref}
                            onClick={(event) => {
                              if (isPlainLeftClick(event)) {
                                event.preventDefault();
                                onNavigate(changesHref);
                              }
                            }}
                            className="block w-full text-left"
                            title={item.latestCommit.subject}
                          >
                            <div className="truncate text-slate-700 hover:text-slate-900">
                              {cleanCommitSubject(item.latestCommit.subject)}
                            </div>
                            <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[10.5px] text-slate-500">
                              <span>
                                {formatCategorySummary(
                                  item.latestCommit.categoryCounts,
                                )}
                              </span>
                              {item.latestCommit.stepPreviews
                                .slice(0, 3)
                                .map((step) => {
                                  const isPred =
                                    step.glyph === 'Constraint' ||
                                    step.glyph === 'Check' ||
                                    step.glyph === 'Applicable';
                                  return (
                                    <span
                                      key={step.key}
                                      className="inline-flex items-center gap-1 rounded border border-slate-200 bg-slate-50 px-1.5 py-0 text-slate-700"
                                    >
                                      {step.stepNumber !== undefined ? (
                                        <span className="text-[9.5px] tabular-nums text-slate-400">
                                          #{step.stepNumber}
                                        </span>
                                      ) : null}
                                      {isPred ? (
                                        <span>{step.glyph}</span>
                                      ) : (
                                        <math
                                          className="cso-math cso-math--unit"
                                          display="inline"
                                        >
                                          <AsciiMathView
                                            expression={step.glyph}
                                          />
                                        </math>
                                      )}
                                    </span>
                                  );
                                })}
                            </div>
                          </a>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right align-top tabular-nums text-slate-600">
                        {item.revisionCount > 0 ? (
                          <span className="rounded-full bg-sky-50 px-2 py-0.5 font-medium text-sky-800">
                            {item.revisionCount}
                          </span>
                        ) : (
                          <span className="text-slate-400">0</span>
                        )}
                      </td>
                      <td className="hidden whitespace-nowrap px-4 py-3 text-right align-top text-slate-500 sm:table-cell">
                        {item.latestCommit
                          ? formatShortDate(item.latestCommit.date)
                          : '—'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </main>
    </div>
  );
}

import { useMemo } from 'react';
import { parseUnifiedPatch, toSplitRows } from './parse-diff.ts';
import {
  type DiffViewMode,
  type FileDiffEntry,
  githubBlobUrl,
  githubCommitUrl,
} from './types.ts';

interface DiffViewerProps {
  readonly files: readonly FileDiffEntry[];
  readonly mode: DiffViewMode;
  readonly commitSha?: string;
}

const STATUS_BADGE: Record<FileDiffEntry['status'], string> = {
  added:
    'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30',
  modified:
    'bg-sky-500/15 text-sky-700 dark:text-sky-300 border-sky-500/30',
  deleted:
    'bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/30',
  renamed:
    'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30',
};

function FileDiffCard({
  file,
  mode,
  commitSha,
}: {
  readonly file: FileDiffEntry;
  readonly mode: DiffViewMode;
  readonly commitSha?: string;
}) {
  const lines = useMemo(() => parseUnifiedPatch(file.patch), [file.patch]);
  const splitRows = useMemo(
    () => (mode === 'split' ? toSplitRows(lines) : []),
    [lines, mode],
  );

  return (
    <div className="overflow-hidden rounded-md border border-border bg-card">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-muted/40 px-3 py-2 text-xs">
        <div className="flex min-w-0 items-center gap-2">
          <span
            className={`inline-flex shrink-0 items-center rounded border px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wide ${STATUS_BADGE[file.status]}`}
          >
            {file.status}
          </span>
          <span className="truncate font-mono text-foreground" title={file.path}>
            {file.oldPath ? `${file.oldPath} → ${file.path}` : file.path}
          </span>
        </div>
        <div className="flex shrink-0 items-center gap-3">
          <span className="font-mono tabular-nums">
            <span className="text-emerald-600 dark:text-emerald-400">
              +{file.additions}
            </span>{' '}
            <span className="text-rose-600 dark:text-rose-400">
              -{file.deletions}
            </span>
          </span>
          {commitSha ? (
            <a
              href={githubBlobUrl(file.path, commitSha)}
              target="_blank"
              rel="noreferrer"
              className="text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
            >
              View file
            </a>
          ) : null}
        </div>
      </div>

      {lines.length === 0 ? (
        <div className="px-3 py-3 text-xs text-muted-foreground">
          No textual diff hunks in this patch.
        </div>
      ) : mode === 'unified' ? (
        <div className="overflow-x-auto">
          <table className="w-full border-collapse font-mono text-[12px] leading-5">
            <tbody>
              {lines.map((line, idx) => {
                if (line.kind === 'hunk' || line.kind === 'meta') {
                  return (
                    <tr
                      key={`${idx}-${line.kind}`}
                      className="bg-sky-500/10 text-sky-800 dark:text-sky-300"
                    >
                      <td className="w-10 select-none border-r border-border/60 px-2 text-right text-[11px] text-muted-foreground">
                        …
                      </td>
                      <td className="w-10 select-none border-r border-border/60 px-2 text-right text-[11px] text-muted-foreground">
                        …
                      </td>
                      <td className="whitespace-pre px-3 py-0.5 text-[11px]">
                        {line.text}
                      </td>
                    </tr>
                  );
                }
                const rowClass =
                  line.kind === 'add'
                    ? 'bg-emerald-500/12 text-foreground'
                    : line.kind === 'del'
                      ? 'bg-rose-500/12 text-foreground'
                      : 'text-foreground/90';
                const gutterClass =
                  line.kind === 'add'
                    ? 'bg-emerald-500/18 text-emerald-700 dark:text-emerald-300'
                    : line.kind === 'del'
                      ? 'bg-rose-500/18 text-rose-700 dark:text-rose-300'
                      : 'text-muted-foreground/70';
                const marker =
                  line.kind === 'add' ? '+' : line.kind === 'del' ? '-' : ' ';
                return (
                  <tr key={`${idx}-${line.oldLine}-${line.newLine}`} className={rowClass}>
                    <td
                      className={`w-10 select-none border-r border-border/50 px-2 text-right text-[11px] tabular-nums ${gutterClass}`}
                    >
                      {line.oldLine ?? ''}
                    </td>
                    <td
                      className={`w-10 select-none border-r border-border/50 px-2 text-right text-[11px] tabular-nums ${gutterClass}`}
                    >
                      {line.newLine ?? ''}
                    </td>
                    <td className="whitespace-pre px-2 py-0">
                      <span
                        className={`mr-1.5 inline-block w-3 select-none ${
                          line.kind === 'add'
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : line.kind === 'del'
                              ? 'text-rose-700 dark:text-rose-400'
                              : 'text-transparent'
                        }`}
                      >
                        {marker}
                      </span>
                      {line.text}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full table-fixed border-collapse font-mono text-[12px] leading-5">
            <colgroup>
              <col className="w-10" />
              <col className="w-[calc(50%-2.5rem)]" />
              <col className="w-10" />
              <col className="w-[calc(50%-2.5rem)]" />
            </colgroup>
            <tbody>
              {splitRows.map((row, idx) => {
                if (row.kind === 'hunk') {
                  return (
                    <tr
                      key={`h-${idx}`}
                      className="bg-sky-500/10 text-sky-800 dark:text-sky-300"
                    >
                      <td
                        colSpan={4}
                        className="whitespace-pre px-3 py-0.5 text-[11px]"
                      >
                        {row.header}
                      </td>
                    </tr>
                  );
                }
                const left = row.left;
                const right = row.right;
                const leftBg =
                  left?.kind === 'del'
                    ? 'bg-rose-500/12'
                    : left?.kind === 'empty'
                      ? 'bg-muted/30'
                      : '';
                const rightBg =
                  right?.kind === 'add'
                    ? 'bg-emerald-500/12'
                    : right?.kind === 'empty'
                      ? 'bg-muted/30'
                      : '';
                return (
                  <tr key={`p-${idx}`}>
                    <td
                      className={`select-none border-r border-border/50 px-2 text-right text-[11px] tabular-nums text-muted-foreground/70 ${leftBg}`}
                    >
                      {left?.line ?? ''}
                    </td>
                    <td
                      className={`overflow-hidden whitespace-pre-wrap break-all border-r border-border px-2 ${leftBg}`}
                    >
                      {left?.kind === 'del' ? (
                        <span className="mr-1 select-none text-rose-700 dark:text-rose-400">
                          -
                        </span>
                      ) : null}
                      {left?.text ?? ''}
                    </td>
                    <td
                      className={`select-none border-r border-border/50 px-2 text-right text-[11px] tabular-nums text-muted-foreground/70 ${rightBg}`}
                    >
                      {right?.line ?? ''}
                    </td>
                    <td
                      className={`overflow-hidden whitespace-pre-wrap break-all px-2 ${rightBg}`}
                    >
                      {right?.kind === 'add' ? (
                        <span className="mr-1 select-none text-emerald-700 dark:text-emerald-400">
                          +
                        </span>
                      ) : null}
                      {right?.text ?? ''}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {file.truncated ? (
        <div className="flex items-center justify-between border-t border-border bg-muted/30 px-3 py-2 text-xs text-muted-foreground">
          <span>
            Showing first 600 of {file.totalLines} diff lines.
          </span>
          {commitSha ? (
            <a
              href={githubCommitUrl(commitSha)}
              target="_blank"
              rel="noreferrer"
              className="font-medium text-foreground underline underline-offset-2"
            >
              View full commit diff on GitHub
            </a>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

export function DiffViewer({ files, mode, commitSha }: DiffViewerProps) {
  return (
    <div className="space-y-3">
      {files.map((file) => (
        <FileDiffCard
          key={file.path}
          file={file}
          mode={mode}
          commitSha={commitSha}
        />
      ))}
    </div>
  );
}

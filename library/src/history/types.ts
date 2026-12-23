export const REPOSITORY_URL =
  'https://github.com/viktar-b/CalculationSourceObject';
export const PRODUCTION_ORIGIN = 'https://library.cs-object.com';

export interface FileDiffEntry {
  readonly path: string;
  readonly oldPath?: string;
  readonly status: 'added' | 'modified' | 'deleted' | 'renamed';
  readonly additions: number;
  readonly deletions: number;
  readonly truncated: boolean;
  readonly totalLines: number;
  readonly patch: string;
}

export interface CommitHistoryEntry {
  readonly sha: string;
  readonly shortSha: string;
  readonly date: string;
  readonly author: string;
  readonly subject: string;
  readonly prNumber?: number;
  readonly additions: number;
  readonly deletions: number;
  readonly files: readonly FileDiffEntry[];
}

export interface BranchDiffEntry {
  readonly baseRef: string;
  readonly additions: number;
  readonly deletions: number;
  readonly files: readonly FileDiffEntry[];
}

export interface CalcHistoryPayload {
  readonly id: string;
  readonly title: string;
  readonly group: string;
  readonly source: string;
  readonly trackedFiles: readonly string[];
  readonly headSha: string;
  readonly headShortSha: string;
  readonly branchName: string;
  readonly shallow: boolean;
  readonly branchDiff?: BranchDiffEntry;
  readonly commits: readonly CommitHistoryEntry[];
}

export interface HistoryIndexReport {
  readonly id: string;
  readonly title: string;
  readonly group: string;
  readonly source: string;
  readonly commitCount: number;
  readonly hasBranchDiff: boolean;
  readonly branchAdditions?: number;
  readonly branchDeletions?: number;
  readonly latestCommit?: {
    readonly sha: string;
    readonly shortSha: string;
    readonly date: string;
    readonly subject: string;
    readonly additions: number;
    readonly deletions: number;
    readonly prNumber?: number;
  };
}

export interface HistoryIndexPayload {
  readonly generatedAt: string;
  readonly headSha: string;
  readonly headShortSha: string;
  readonly branchName: string;
  readonly baseRef?: string;
  readonly shallow: boolean;
  readonly reports: readonly HistoryIndexReport[];
}

export type DiffViewMode = 'unified' | 'split';

export function githubCommitUrl(sha: string): string {
  return `${REPOSITORY_URL}/commit/${encodeURIComponent(sha)}`;
}

export function githubPrUrl(prNumber: number): string {
  return `${REPOSITORY_URL}/pull/${prNumber}`;
}

export function githubBlobUrl(repoPath: string, ref = 'main'): string {
  return `${REPOSITORY_URL}/blob/${encodeURIComponent(ref)}/${repoPath}`;
}

export function githubCommitsUrl(repoPath: string, ref = 'main'): string {
  return `${REPOSITORY_URL}/commits/${encodeURIComponent(ref)}/${repoPath}`;
}

export function formatShortDate(isoDate: string): string {
  if (!isoDate) return '';
  const parsed = new Date(isoDate);
  if (Number.isNaN(parsed.getTime())) return isoDate;
  return parsed.toLocaleDateString('en-GB', {
    year: 'numeric',
    month: 'short',
    day: '2-digit',
  });
}

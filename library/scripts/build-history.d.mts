export interface BuildHistoryResult {
  readonly index: unknown;
  readonly byId: ReadonlyMap<string, unknown>;
}

export interface BuildHistoryOptions {
  readonly maxCommits?: number;
  readonly python?: string;
}

export function buildLibraryHistory(
  libraryDir: string,
  options?: BuildHistoryOptions,
): BuildHistoryResult;

export function writeLibraryHistory(
  libraryDir: string,
  outDir: string,
  options?: BuildHistoryOptions,
): { readonly reportCount: number; readonly shallow: boolean };

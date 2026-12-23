export interface BuildHistoryResult {
  readonly index: unknown;
  readonly byId: ReadonlyMap<string, unknown>;
}

export function buildLibraryHistory(
  libraryDir: string,
  options?: {
    readonly maxCommits?: number;
    readonly maxPerReport?: number;
  },
): BuildHistoryResult;

export function writeLibraryHistory(
  libraryDir: string,
  outDir: string,
  options?: {
    readonly maxCommits?: number;
    readonly maxPerReport?: number;
  },
): { readonly reportCount: number; readonly shallow: boolean };

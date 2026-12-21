import type { Dirent } from 'node:fs';

export function failUsage(message: string, asJson?: boolean): never;
export function parseConcurrencyValue(
  raw: string,
  source: string,
  asJson?: boolean,
): number;
export function resolveConcurrency(
  concurrencyArg: number | undefined,
  asJson?: boolean,
): number;
export function resolvePython(libraryDir: string): string;
export function toPosixRelPath(baseDir: string, filePath: string): string;
export function walkDirectory(
  dir: string,
  onEntry: (entry: Dirent, fullPath: string) => void,
  options?: { shouldIgnore?: (name: string) => boolean },
): void;
export function collectFiles(
  dir: string,
  predicate: (name: string, fullPath: string) => boolean,
  options?: { shouldIgnore?: (name: string) => boolean },
): string[];
export function collectCalculationFiles(dir: string): string[];
export function collectTestCaseFiles(dir: string): string[];
